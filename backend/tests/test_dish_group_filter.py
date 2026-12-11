"""
家味 · Family Chef - 最高级分组分类（主食/零食/饮品）测试 (Quick Task 261211-ee9)

验证 create_group_categories() 的幂等性（type+name 判重、parent_id 均 None）、
以及 dish_service.list_dishes(groups=[...]) 按 type=group 子查询过滤的行为
（传入 groups 只返回归属该分组的菜品；不传 groups 返回全部）。

注意：与 test_initial_data.py 相同的套路 —— initial_data.py 的 seed 函数
使用 app.database.async_session_factory（生产会话工厂），patch_session_factory
autouse fixture 将其重定向到 conftest.py 的 test_session_factory，
使 seed 写入与断言查询落在同一 in-memory DB。
"""

import pytest
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.initial_data import create_group_categories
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
    """
    将 initial_data 模块的生产会话工厂重定向到测试用 in-memory 工厂。

    create_group_categories 直接 import async_session_factory（模块级绑定），
    故需在 app.initial_data 命名空间内替换为 conftest.test_session_factory。
    """
    from tests.conftest import test_session_factory
    import app.initial_data as initial_data_module
    monkeypatch.setattr(initial_data_module, "async_session_factory", test_session_factory)


# ========== seed 幂等测试 ==========

@pytest.mark.asyncio
async def test_create_group_categories_idempotent(db):
    """调用两次后 group 分类恰为 4 条（主食/零食/饮品/食材），parent_id 全为 None。"""
    await create_group_categories()
    await create_group_categories()  # 第二次：应整体跳过，不重复插入

    res = await db.execute(
        select(Category).where(Category.type == "group")
    )
    groups = res.scalars().all()

    assert len(groups) == 4
    assert {g.name for g in groups} == {"主食", "零食", "饮品", "食材"}
    for g in groups:
        assert g.parent_id is None


# ========== groups 过滤行为测试 ==========

@pytest.mark.asyncio
async def test_list_dishes_groups_filter(db):
    """groups=[主食id] 只返回归属主食的菜品；groups=None 返回全部（含未归属分组的菜品）。"""
    await create_group_categories()

    # 取得 主食 分组 id
    res = await db.execute(select(Category).where(Category.type == "group", Category.name == "主食"))
    zhushi = res.scalar_one()

    # 构造厨师
    chef = User(
        username="chef",
        password_hash=hash_password("chef123"),
        display_name="厨师",
        role="chef",
        is_active=True,
        force_pwd_change=False,
    )
    db.add(chef)
    await db.flush()

    # 再构造一个口味分类（挂到不归属分组的菜品上，验证其不出现在 groups 过滤结果中）
    taste = Category(name="辣", type="taste", parent_id=None)
    db.add(taste)
    await db.flush()

    # 菜品 A：挂 主食 分组
    dish_a = Dish(name="红烧肉", status="enabled", is_semifinished=False)
    db.add(dish_a)
    await db.flush()
    db.add(DishCategory(dish_id=dish_a.id, category_id=zhushi.id))
    db.add(DishChef(dish_id=dish_a.id, chef_id=chef.id, status="published"))

    # 菜品 B：只挂口味分类，不归属任何 group
    dish_b = Dish(name="辣子鸡", status="enabled", is_semifinished=False)
    db.add(dish_b)
    await db.flush()
    db.add(DishCategory(dish_id=dish_b.id, category_id=taste.id))
    db.add(DishChef(dish_id=dish_b.id, chef_id=chef.id, status="published"))

    await db.flush()

    params = PaginationParams(page=1, page_size=20)

    # 传入 groups=[主食id]：只返回菜品 A
    items, total = await dish_service.list_dishes(db, params, groups=[zhushi.id])
    assert total == 1
    assert [d.name for d in items] == ["红烧肉"]

    # 不传 groups：返回全部（含未归属分组的菜品 B）
    items, total = await dish_service.list_dishes(db, params)
    assert total == 2
    assert {d.name for d in items} == {"红烧肉", "辣子鸡"}


@pytest.mark.asyncio
async def test_list_dishes_groups_filter_with_categories_loaded(db):
    """groups 过滤结果经 selectinload 预加载 categories 后可见分组关系（访客/前端过滤依赖）。"""
    await create_group_categories()

    res = await db.execute(select(Category).where(Category.type == "group", Category.name == "饮品"))
    yinpin = res.scalar_one()

    chef = User(
        username="chef2",
        password_hash=hash_password("chef123"),
        display_name="厨师二",
        role="chef",
        is_active=True,
        force_pwd_change=False,
    )
    db.add(chef)
    await db.flush()

    dish = Dish(name="冰美式", status="enabled", is_semifinished=False)
    db.add(dish)
    await db.flush()
    db.add(DishCategory(dish_id=dish.id, category_id=yinpin.id))
    db.add(DishChef(dish_id=dish.id, chef_id=chef.id, status="published"))
    await db.flush()

    params = PaginationParams(page=1, page_size=20)
    items, total = await dish_service.list_dishes(db, params, groups=[yinpin.id])
    assert total == 1

    # 重新查询并预加载 categories（模拟路由响应序列化路径）
    res = await db.execute(
        select(Dish)
        .where(Dish.id == items[0].id)
        .options(selectinload(Dish.categories).selectinload(DishCategory.category))
    )
    loaded = res.scalar_one()
    cat_ids = [dc.category_id for dc in loaded.categories]
    assert yinpin.id in cat_ids
