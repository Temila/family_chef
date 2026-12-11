"""
家味 · Family Chef - group 分组分类管理守卫测试 (Quick Task 261211-ee9 增量 3)

验证分组分类（主食/零食/饮品，type=group）在分类管理 API 上的系统保护：
create/update/delete 全部拒绝（400 + 中文文案）；普通 taste 标签 CRUD 不受影响；
taste 标签挂 group 父分类的归属链路照常可用（管理端 scope 新建的前端行为契约）。

group 分类由 initial_data.create_group_categories 幂等 seed，不允许手动管理。
seed 函数使用 app.database.async_session_factory（生产会话工厂），与
test_initial_data.py / test_dish_group_filter.py 相同套路 —— patch_session_factory
autouse fixture 将其重定向到 conftest.py 的 test_session_factory。
"""

import pytest
from sqlalchemy import select

from app.initial_data import create_group_categories
from app.models.category import Category


# ========== 环境守卫与会话工厂重置 ==========

@pytest.fixture(autouse=True)
def enable_seed_env(monkeypatch):
    """自动启用 seed 环境变量（production 守卫放行）。"""
    monkeypatch.setenv("ENVIRONMENT", "development")


@pytest.fixture(autouse=True)
def patch_session_factory(monkeypatch):
    """
    将 initial_data 模块的生产会话工厂重定向到测试用 in-memory 工厂。

    create_group_categories 直接 import async_session_factory（模块级绑定），
    故需在 app.initial_data 命名空间内替换为 conftest.test_session_factory。
    """
    from tests.conftest import test_session_factory
    import app.initial_data as initial_data_module
    monkeypatch.setattr(initial_data_module, "async_session_factory", test_session_factory)


@pytest.fixture
async def group_categories(db):
    """seed 三个分组分类并返回 名称→id 映射（走 create_group_categories 真实链路，内部 commit）。"""
    await create_group_categories()
    res = await db.execute(
        select(Category).where(Category.type == "group")
    )
    return {c.name: c.id for c in res.scalars().all()}


# ========== group 分类的写操作守卫 ==========

@pytest.mark.asyncio
async def test_create_group_category_rejected(client, admin_token, group_categories):
    """POST type=group → 400「分组分类由系统管理，不允许手动创建」。"""
    res = await client.post(
        "/api/categories",
        json={"name": "夜宵", "type": "group", "parent_id": None, "sort_order": 0},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 400
    assert res.json()["detail"] == "分组分类由系统管理，不允许手动创建"


@pytest.mark.asyncio
async def test_update_group_category_rejected(client, admin_token, group_categories):
    """PUT 改名 group 分类 → 400「分组分类由系统管理，不允许修改」。"""
    res = await client.put(
        f"/api/categories/{group_categories['主食']}",
        json={"name": "正餐"},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 400
    assert res.json()["detail"] == "分组分类由系统管理，不允许修改"


@pytest.mark.asyncio
async def test_update_to_group_type_rejected(client, admin_token, group_categories):
    """PUT 把普通 taste 分类的 type 改为 group → 400「不允许将分类改为分组类型」。"""
    from tests.conftest import test_session_factory

    # 造一个普通 taste 分类（独立 session + commit，保证 HTTP 请求侧可见）
    async with test_session_factory() as session:
        taste = Category(name="辣", type="taste", parent_id=None)
        session.add(taste)
        await session.commit()
        taste_id = taste.id

    res = await client.put(
        f"/api/categories/{taste_id}",
        json={"name": "辣", "type": "group"},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 400
    assert res.json()["detail"] == "不允许将分类改为分组类型"


@pytest.mark.asyncio
async def test_delete_group_category_rejected(client, admin_token, group_categories):
    """DELETE group 分类 → 400「分组分类由系统管理，不允许删除」。"""
    res = await client.delete(
        f"/api/categories/{group_categories['饮品']}",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 400
    assert res.json()["detail"] == "分组分类由系统管理，不允许删除"


# ========== 普通 taste 标签 CRUD 不受影响 ==========

@pytest.mark.asyncio
async def test_taste_crud_unaffected(client, admin_token, group_categories, db):
    """挂维度节点的 taste 标签创建/更新/删除照常工作（守卫不误伤正常 CRUD）。

    三级树守卫后标签必须挂维度分类（无父 taste 会被 400），此处挂「主食.口味」走完整 CRUD。
    """
    from app.initial_data import create_dimension_nodes

    await create_dimension_nodes()

    res = await db.execute(
        select(Category).where(
            Category.type == "dimension",
            Category.name == "口味",
            Category.parent_id == group_categories["主食"],
        )
    )
    zhushi_taste = res.scalar_one()
    headers = {"Authorization": f"Bearer {admin_token}"}

    # 创建（挂维度）
    res = await client.post(
        "/api/categories",
        json={"name": "微辣", "type": "taste", "parent_id": zhushi_taste.id},
        headers=headers,
    )
    assert res.status_code == 201
    created = res.json()
    assert created["name"] == "微辣"
    assert created["type"] == "taste"
    assert created["parent_id"] == zhushi_taste.id

    # 更新（仅改名，不传 type/parent）
    res = await client.put(
        f"/api/categories/{created['id']}",
        json={"name": "中辣"},
        headers=headers,
    )
    assert res.status_code == 200
    assert res.json()["name"] == "中辣"

    # 删除
    res = await client.delete(f"/api/categories/{created['id']}", headers=headers)
    assert res.status_code == 204


# ========== scope 归属链路自检 ==========

@pytest.mark.asyncio
async def test_taste_with_dimension_parent_created(client, admin_token, group_categories, db):
    """taste 标签挂「主食.种类」维度节点创建成功（三级树契约：parent_id === 维度节点 id）。

    三级树守卫生效后 taste 挂 group 父分类会被 400（标签必须归属维度分类），
    归属链路改为：维度节点（主食.种类）→ L3 标签。
    """
    from app.initial_data import create_dimension_nodes

    await create_dimension_nodes()

    res = await db.execute(
        select(Category).where(
            Category.type == "dimension",
            Category.name == "种类",
            Category.parent_id == group_categories["主食"],
        )
    )
    zhushi_kind = res.scalar_one()

    res = await client.post(
        "/api/categories",
        json={"name": "米线", "type": "taste", "parent_id": zhushi_kind.id},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res.status_code == 201
    assert res.json()["parent_id"] == zhushi_kind.id
