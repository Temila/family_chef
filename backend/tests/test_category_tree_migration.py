"""
家味 · Family Chef - 三级分类树迁移与守卫测试 (Quick Task 261211-ee9 增量 4)

验证 migrate_legacy_tags_to_tree() 的存量自动复制迁移（D-01）：
  - 副本存在性（region 在主食/零食/饮品的「种类」维度下各一份；cuisine 仅主食.菜系）
  - 菜品关联复制到所有副本、指向存量行的关联清理
  - 存量行软删（is_active=False，可人工恢复）、迁移幂等（二次执行副本数不变）
  - category_ids 通用筛选（不限 type，任一命中）
  - 守卫扩展：食材分类下禁建子级、dimension CRUD 放行（走 httpx AsyncClient + admin_token）

seed 函数使用 app.database.async_session_factory（生产会话工厂），与
test_dish_group_filter.py 相同套路 —— patch_session_factory autouse fixture
将其重定向到 conftest.py 的 test_session_factory。
"""

import pytest
from sqlalchemy import select

from app.initial_data import (
    create_group_categories,
    create_dimension_nodes,
    migrate_legacy_tags_to_tree,
)
from app.models.category import Category
from app.models.dish import Dish, DishCategory, DishChef
from app.models.user import User
from app.services.dish_service import dish_service
from app.utils.pagination import PaginationParams
from app.utils.security import hash_password


# ========== 环境守卫与会话工厂重置 ==========

@pytest.fixture(autouse=True)
def enable_seed_env(monkeypatch):
    """自动启用 seed 环境变量（production 守卫放行）。"""
    monkeypatch.setenv("ENVIRONMENT", "development")


@pytest.fixture(autouse=True)
def patch_session_factory(monkeypatch):
    """将 initial_data 模块的生产会话工厂重定向到测试用 in-memory 工厂。"""
    from tests.conftest import test_session_factory
    import app.initial_data as initial_data_module
    monkeypatch.setattr(initial_data_module, "async_session_factory", test_session_factory)


async def _seed_legacy_tree():
    """建立三级树基座（L1 分组 + L2 维度节点）。"""
    await create_group_categories()
    await create_dimension_nodes()


async def _make_legacy_data():
    """构造存量平铺数据：全局 region/taste/season + 挂 region 的 cuisine + 菜品关联。"""
    from tests.conftest import test_session_factory

    async with test_session_factory() as session:
        chef = User(
            username="chef", password_hash=hash_password("chef123"),
            display_name="厨师", role="chef", is_active=True, force_pwd_change=False,
        )
        session.add(chef)
        await session.flush()

        # 存量全局标签（parent_id IS NULL）
        zhongcan = Category(name="中餐", type="region", parent_id=None)
        qita = Category(name="其他", type="region", parent_id=None)
        la = Category(name="辣", type="taste", parent_id=None)
        chunji = Category(name="春季", type="season", parent_id=None)
        session.add_all([zhongcan, qita, la, chunji])
        await session.flush()

        # 旧两段式 cuisine（挂存量 region）
        sichuan = Category(name="川菜", type="cuisine", parent_id=zhongcan.id)
        session.add(sichuan)
        await session.flush()

        # 菜品 A：关联 中餐 + 辣 + 川菜（覆盖三种存量类型的关联复制）
        dish_a = Dish(name="麻婆豆腐", status="enabled", is_semifinished=False)
        session.add(dish_a)
        await session.flush()
        session.add_all([
            DishCategory(dish_id=dish_a.id, category_id=zhongcan.id),
            DishCategory(dish_id=dish_a.id, category_id=la.id),
            DishCategory(dish_id=dish_a.id, category_id=sichuan.id),
            DishChef(dish_id=dish_a.id, chef_id=chef.id, status="published"),
        ])

        # 菜品 B：无任何分类关联（不应被迁移触碰）
        dish_b = Dish(name="白粥", status="enabled", is_semifinished=False)
        session.add(dish_b)
        await session.flush()
        session.add(DishChef(dish_id=dish_b.id, chef_id=chef.id, status="published"))

        await session.commit()
        return {
            "chef_id": chef.id,
            "dish_a_id": dish_a.id,
            "legacy_ids": {"中餐": zhongcan.id, "其他": qita.id, "辣": la.id, "春季": chunji.id, "川菜": sichuan.id},
        }


async def _dim_id(session, group_name, dim_name):
    """查询某分组下某维度节点 id。"""
    res = await session.execute(
        select(Category.id).where(
            Category.type == "group", Category.name == group_name
        )
    )
    gid = res.scalar_one()
    res = await session.execute(
        select(Category.id).where(
            Category.type == "dimension", Category.name == dim_name, Category.parent_id == gid
        )
    )
    return res.scalar_one()


# ========== 迁移：副本/关联/清理/软删（增量 5 语义：副本仅主食） ==========

@pytest.mark.asyncio
async def test_migration_copies_to_zhushi_only(db):
    """迁移后：副本仅在主食对应维度下（零食/饮品不接收），菜品关联复制到主食副本，存量行软删、旧关联清理。"""
    await _seed_legacy_tree()
    made = await _make_legacy_data()

    await migrate_legacy_tags_to_tree()

    # 副本仅主食.种类（仅统计活跃行，软删存量行不计）
    zhushi_kind = await _dim_id(db, "主食", "种类")
    res = await db.execute(
        select(Category).where(
            Category.type == "region", Category.name == "中餐", Category.is_active == True  # noqa: E712
        )
    )
    zhushi_copies = res.scalars().all()
    assert len(zhushi_copies) == 1
    assert zhushi_copies[0].parent_id == zhushi_kind

    # 增量 5 语义：零食/饮品的种类维度下不再有中餐副本
    for side in ("零食", "饮品"):
        side_kind = await _dim_id(db, side, "种类")
        res = await db.execute(
            select(Category).where(
                Category.type == "region", Category.name == "中餐", Category.parent_id == side_kind
            )
        )
        assert res.scalars().all() == [], f"{side}.种类 下不应有中餐副本"

    # cuisine 仅主食.菜系（软删存量行不计）
    zhushi_caixi = await _dim_id(db, "主食", "菜系")
    res = await db.execute(
        select(Category).where(
            Category.type == "cuisine", Category.name == "川菜", Category.is_active == True  # noqa: E712
        )
    )
    caixi_copies = res.scalars().all()
    assert len(caixi_copies) == 1
    assert caixi_copies[0].parent_id == zhushi_caixi

    # 存量行软删（is_active=False，可人工恢复）
    res = await db.execute(select(Category).where(Category.id.in_(list(made["legacy_ids"].values()))))
    for c in res.scalars().all():
        assert c.is_active is False

    # 指向存量行的 DishCategory 已清理
    res = await db.execute(
        select(DishCategory).where(DishCategory.category_id.in_(list(made["legacy_ids"].values())))
    )
    assert res.scalars().all() == []

    # 菜品 A 关联复制：仅对存量时被菜品 A 关联的行（中餐/辣/川菜）断言副本关联到位；
    # 「其他/春季」存量行无菜品关联，仅要求副本存在（不复制空关联）
    res = await db.execute(
        select(DishCategory.category_id).where(DishCategory.dish_id == made["dish_a_id"])
    )
    dish_cat_ids = {row[0] for row in res.all()}
    linked_legacy = {"中餐", "辣", "川菜"}
    for name, legacy_id in made["legacy_ids"].items():
        res = await db.execute(
            select(Category.id).where(
                Category.name == name, Category.is_active == True,  # noqa: E712
                Category.parent_id.isnot(None),
            )
        )
        copy_ids = [row[0] for row in res.all()]
        assert copy_ids, f"{name} 应有活跃副本"
        if name in linked_legacy:
            assert set(copy_ids) & dish_cat_ids, f"{name} 的副本应被复制关联到菜品 A"
        assert legacy_id not in dish_cat_ids, f"{name} 的存量行关联应已清理"


# ========== 增量 5 修正阶段：ingredient 挂食材 + 清零食/饮品错误副本 ==========

@pytest.mark.asyncio
async def test_migration_fixes_ingredient_and_cleans_side_copies(db):
    """修正阶段：无父 ingredient 挂食材分组；零食/饮品维度下错误副本连同关联硬删；二次执行幂等。"""
    from tests.conftest import test_session_factory

    await _seed_legacy_tree()

    # 构造修正场景（直插，绕过 service 守卫）：无父 ingredient + 零食/饮品维度下的错误副本及其关联
    async with test_session_factory() as session:
        res = await session.execute(select(Category.id).where(Category.type == "group", Category.name == "食材"))
        shicai_id = res.scalar_one()

        ing1 = Category(name="测试肉类", type="ingredient", parent_id=None)
        ing2 = Category(name="测试蔬菜", type="ingredient", parent_id=None)
        session.add_all([ing1, ing2])
        await session.flush()

        chef = User(
            username="fix_chef", password_hash=hash_password("chef123"),
            display_name="厨师", role="chef", is_active=True, force_pwd_change=False,
        )
        dish = Dish(name="修正测试菜", status="enabled", is_semifinished=False)
        session.add_all([chef, dish])
        await session.flush()
        session.add(DishChef(dish_id=dish.id, chef_id=chef.id, status="published"))

        # 错误副本：辣 挂 零食.口味；中餐 挂 饮品.种类（各带一条菜品关联）
        for side in ("零食", "饮品"):
            res = await session.execute(
                select(Category.id).where(
                    Category.type == "dimension", Category.name == ("口味" if side == "零食" else "种类"),
                    Category.parent_id == (await session.execute(
                        select(Category.id).where(Category.type == "group", Category.name == side)
                    )).scalar_one(),
                )
            )
            dim_id = res.scalar_one()
            bad = Category(name="辣" if side == "零食" else "中餐",
                           type="taste" if side == "零食" else "region", parent_id=dim_id)
            session.add(bad)
            await session.flush()
            session.add(DishCategory(dish_id=dish.id, category_id=bad.id))

        await session.commit()
        ing_ids = [ing1.id, ing2.id]
        dish_id = dish.id

    await migrate_legacy_tags_to_tree()

    # a) 无父 ingredient 已挂食材分组
    res = await db.execute(select(Category).where(Category.id.in_(ing_ids)))
    for c in res.scalars().all():
        assert c.parent_id == shicai_id

    # b) 零食/饮品维度下的活跃 L3 全部清空（硬删）
    for side in ("零食", "饮品"):
        side_kind = await _dim_id(db, side, "口味")
        side_kind2 = await _dim_id(db, side, "种类")
        res = await db.execute(
            select(Category).where(
                Category.parent_id.in_([side_kind, side_kind2]), Category.is_active == True  # noqa: E712
            )
        )
        assert res.scalars().all() == [], f"{side} 维度下不应有活跃 L3"

    # 无悬挂关联（dish_categories 指向已删行的行应一并删除）
    res = await db.execute(
        select(DishCategory).join(Category, DishCategory.category_id == Category.id).where(
            Category.is_active == True  # noqa: E712
        )
    )
    linked_ids = {dc.category_id for dc in res.scalars().all()}

    # 软删/已删副本的 category_id 不应残留在 dish_categories（悬挂检查）
    res = await db.execute(
        select(DishCategory.category_id)
        .outerjoin(Category, DishCategory.category_id == Category.id)
        .where(Category.id == None)  # noqa: E711
    )
    assert res.all() == [], "不应存在悬挂 dish_categories 关联"

    # 幂等：二次执行后各计数不变
    res = await db.execute(select(Category).where(Category.is_active == True))  # noqa: E712
    count_first = len(res.scalars().all())
    await migrate_legacy_tags_to_tree()
    res = await db.execute(select(Category).where(Category.is_active == True))  # noqa: E712
    assert len(res.scalars().all()) == count_first


@pytest.mark.asyncio
async def test_migration_is_idempotent(db):
    """二次执行迁移：副本数不变（幂等出口：无活跃存量行 → 跳过）。"""
    await _seed_legacy_tree()
    await _make_legacy_data()

    await migrate_legacy_tags_to_tree()

    res = await db.execute(
        select(Category).where(Category.is_active == True)  # noqa: E712
    )
    count_first = len(res.scalars().all())

    await migrate_legacy_tags_to_tree()  # 第二次：应直接跳过

    res = await db.execute(
        select(Category).where(Category.is_active == True)  # noqa: E712
    )
    assert len(res.scalars().all()) == count_first


@pytest.mark.asyncio
async def test_migration_skips_when_no_legacy(db):
    """无存量行 → 直接跳过（全新库走 preset，不误伤三级树节点）。"""
    await _seed_legacy_tree()
    res = await db.execute(select(Category))
    before = len(res.scalars().all())

    await migrate_legacy_tags_to_tree()

    res = await db.execute(select(Category))
    assert len(res.scalars().all()) == before  # 未新增任何行


# ========== category_ids 通用筛选 ==========

@pytest.mark.asyncio
async def test_list_dishes_category_ids_filter(db):
    """category_ids=[L3 副本 id] 只返回关联该标签的菜品；不传返回全部（无 type 检查）。"""
    await _seed_legacy_tree()
    made = await _make_legacy_data()
    await migrate_legacy_tags_to_tree()

    # 取菜品 A 的「中餐」副本 id（region L3）
    res = await db.execute(
        select(Category.id).where(Category.type == "region", Category.name == "中餐", Category.is_active == True)  # noqa: E712
    )
    copy_ids = [row[0] for row in res.all()]

    params = PaginationParams(page=1, page_size=20)
    items, total = await dish_service.list_dishes(db, params, category_ids=copy_ids)
    assert total == 1
    assert items[0].name == "麻婆豆腐"

    items, total = await dish_service.list_dishes(db, params)
    assert total == 2  # 麻婆豆腐 + 白粥

    # groups 参数继续生效：白粥未挂分组，分组过滤后仅剩麻婆豆腐（迁移时其副本关联包含 L1？否——
    # 白粥无分类关联；麻婆豆腐仅挂存量类型副本，无 L1 分组。此处验证 groups 与 category_ids 正交：
    # groups=[食材] 应返回 0，两参数同时使用不互相干扰）
    res = await db.execute(select(Category.id).where(Category.type == "group", Category.name == "食材"))
    shicai_id = res.scalar_one()
    items, total = await dish_service.list_dishes(db, params, groups=[shicai_id])
    assert total == 0


# ========== 守卫扩展（HTTP 层） ==========

@pytest.mark.asyncio
async def test_create_child_under_ingredient_rejected(client, admin_token):
    """食材分类（type=ingredient 条目，如肉类）下创建子分类 → 400。

    注意：守卫针对 type='ingredient' 的分类条目（不允许再挂子级）；
    「食材」L1 分组下新建 ingredient 分类是管理页食材 tab 的正常操作，放行。
    """
    from tests.conftest import test_session_factory

    async with test_session_factory() as session:
        roulei = Category(name="肉类", type="ingredient", parent_id=None)
        session.add(roulei)
        await session.commit()
        roulei_id = roulei.id

    res = await client.post(
        "/api/categories",
        json={"name": "猪肉", "type": "ingredient", "parent_id": roulei_id},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 400
    assert res.json()["detail"] == "食材分类下不允许创建子分类"


@pytest.mark.asyncio
async def test_dimension_crud_allowed(client, admin_token):
    """维度节点 CRUD 放行：创建 → 改名 → 删除（无子级）。"""
    from tests.conftest import test_session_factory

    async with test_session_factory() as session:
        zhushi = Category(name="主食", type="group", parent_id=None)
        session.add(zhushi)
        await session.commit()
        zhushi_id = zhushi.id

    headers = {"Authorization": f"Bearer {admin_token}"}

    # 创建维度
    res = await client.post(
        "/api/categories",
        json={"name": "场景", "type": "dimension", "parent_id": zhushi_id},
        headers=headers,
    )
    assert res.status_code == 201
    dim = res.json()

    # 改名
    res = await client.put(
        f"/api/categories/{dim['id']}",
        json={"name": "用餐场景", "type": "dimension"},
        headers=headers,
    )
    assert res.status_code == 200
    assert res.json()["name"] == "用餐场景"

    # 删除（无子级，子分类检查通过）
    res = await client.delete(f"/api/categories/{dim['id']}", headers=headers)
    assert res.status_code == 204


@pytest.mark.asyncio
async def test_tag_without_dimension_parent_rejected(client, admin_token):
    """标签（taste）不带维度父分类 → 400「标签必须归属维度分类」。"""
    res = await client.post(
        "/api/categories",
        json={"name": "微辣", "type": "taste", "parent_id": None},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 400
    assert res.json()["detail"] == "标签必须归属维度分类"


@pytest.mark.asyncio
async def test_dimension_under_wrong_parent_rejected(client, admin_token):
    """维度挂在食材分组下 → 400「维度必须归属主食/零食/饮品分组」。"""
    from tests.conftest import test_session_factory

    async with test_session_factory() as session:
        shicai = Category(name="食材", type="group", parent_id=None)
        session.add(shicai)
        await session.commit()
        shicai_id = shicai.id

    res = await client.post(
        "/api/categories",
        json={"name": "种类", "type": "dimension", "parent_id": shicai_id},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 400
    assert res.json()["detail"] == "维度必须归属主食/零食/饮品分组"
