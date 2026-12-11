"""
家味 · Family Chef - 初始化数据
"""

import os
import random

from sqlalchemy import select
from app.database import async_session_factory
from app.models.user import User
from app.utils.security import hash_password


async def create_initial_data():
    """创建初始化数据（默认管理员账号）"""
    async with async_session_factory() as session:
        # 检查是否已存在管理员
        result = await session.execute(
            select(User).where(User.username == "admin")
        )
        admin = result.scalar_one_or_none()
        
        if admin:
            print("✅ 管理员账号已存在，跳过初始化")
            return
        
        # 创建默认管理员账号
        admin = User(
            username="admin",
            password_hash=hash_password("admin"),
            display_name="管理员",
            role="admin",
            force_pwd_change=True,
        )
        session.add(admin)
        await session.commit()
        
        print("✅ 默认管理员账号创建成功 (admin/admin)")
        print("⚠️  首次登录后请修改密码")

        result = await session.execute(
            select(User).where(User.username == "__guest__")
        )
        guest = result.scalar_one_or_none()

        if guest:
            print("✅ 虚拟访客用户已存在，跳过创建")
            return

        guest_user = User(
            username="__guest__",
            password_hash=hash_password("never-used-guest-account-placeholder-password-!@#$%"),
            display_name="访客",
            role="user",
            is_active=False,
            force_pwd_change=False,
        )
        session.add(guest_user)
        await session.commit()
        print("✅ 虚拟访客用户创建成功 (__guest__, is_active=False)")


async def create_preset_categories():
    """预置分类（三级树版）：仅全新库（除 group/dimension 外无任何分类）时执行。

    存量库（已有平铺标签）不走此函数，由 migrate_legacy_tags_to_tree() 自动复制迁移。
    预置逻辑：region/taste/season 预置列表创建为 L3（保留语义 type，parent=主食对应维度节点），
    cuisine 预置列表 parent=主食.菜系 维度节点；删除旧的「region 全局行 + cuisine 挂 region」平铺逻辑。
    """
    from app.models.category import Category

    async with async_session_factory() as session:
        result = await session.execute(select(Category))
        existing = result.scalars().all()

        # 除 group/dimension 外已有任何分类 → 存量库，交给迁移函数处理
        non_system = [c for c in existing if c.type not in ("group", "dimension")]
        if non_system:
            print("✅ 存在存量标签分类，预置跳过（交由迁移函数处理）")
            return

        # 取 L1 分组与主食下的 L2 维度节点 id 映射
        result = await session.execute(select(Category).where(Category.type == "group"))
        group_ids = {c.name: c.id for c in result.scalars().all()}
        zhushi_id = group_ids.get("主食")
        result = await session.execute(
            select(Category).where(Category.type == "dimension", Category.parent_id == zhushi_id)
        )
        dim_ids = {c.name: c.id for c in result.scalars().all()}

        if not zhushi_id or not dim_ids:
            print("⚠️  主食分组或其维度节点不存在，跳过预置分类")
            return

        # 预置 L3 标签：region/taste/season → 主食对应维度； cuisine → 主食.菜系；
        # ingredient 直挂「食材」L1 分组（增量 5 语义，一次到位；食材分组缺失时 parent 为 None 由迁移修正兜底）
        result = await session.execute(
            select(Category).where(Category.type == "group", Category.name == "食材")
        )
        shicai_group = result.scalar_one_or_none()
        shicai_id = shicai_group.id if shicai_group else None

        preset_tags = [
            {"name": "中餐", "type": "region", "parent_id": dim_ids.get("种类")},
            {"name": "西餐", "type": "region", "parent_id": dim_ids.get("种类")},
            {"name": "日料", "type": "region", "parent_id": dim_ids.get("种类")},
            {"name": "印度菜", "type": "region", "parent_id": dim_ids.get("种类")},
            {"name": "东南亚菜", "type": "region", "parent_id": dim_ids.get("种类")},
            {"name": "黑暗料理界", "type": "region", "parent_id": dim_ids.get("种类")},
            {"name": "其他", "type": "region", "parent_id": dim_ids.get("种类")},

            {"name": "辣", "type": "taste", "parent_id": dim_ids.get("口味")},
            {"name": "甜", "type": "taste", "parent_id": dim_ids.get("口味")},
            {"name": "酸", "type": "taste", "parent_id": dim_ids.get("口味")},
            {"name": "清淡", "type": "taste", "parent_id": dim_ids.get("口味")},

            {"name": "春季", "type": "season", "parent_id": dim_ids.get("季节")},
            {"name": "夏季", "type": "season", "parent_id": dim_ids.get("季节")},
            {"name": "秋季", "type": "season", "parent_id": dim_ids.get("季节")},
            {"name": "冬季", "type": "season", "parent_id": dim_ids.get("季节")},

            {"name": "肉类", "type": "ingredient", "parent_id": shicai_id},
            {"name": "蔬菜", "type": "ingredient", "parent_id": shicai_id},
            {"name": "海鲜", "type": "ingredient", "parent_id": shicai_id},
            {"name": "水果", "type": "ingredient", "parent_id": shicai_id},
            {"name": "调味品", "type": "ingredient", "parent_id": shicai_id},
            {"name": "其他", "type": "ingredient", "parent_id": shicai_id},
            {"name": "辅料", "type": "ingredient", "parent_id": shicai_id},
            {"name": "蘑菇", "type": "ingredient", "parent_id": shicai_id},
        ]

        cuisine_names = ["川菜", "鲁菜", "粤菜", "苏菜", "浙菜", "闽菜", "湘菜", "徽菜"]
        caixi_id = dim_ids.get("菜系")
        for name in cuisine_names:
            preset_tags.append({"name": name, "type": "cuisine", "parent_id": caixi_id})

        created = 0
        for cat_data in preset_tags:
            if cat_data["parent_id"] is None and cat_data["type"] != "ingredient":
                continue  # 维度节点缺失时跳过对应标签（守卫）
            session.add(Category(**cat_data))
            created += 1

        await session.commit()
        print(f"✅ 预设分类数据创建成功 ({created} 个 L3 标签，挂主食维度节点)")


async def migrate_legacy_tags_to_tree():
    """三级树迁移 + 增量 5 语义修正（幂等，可安全重复执行）。

    修正阶段（对全新库/已迁移库均生效，先于存量识别执行）：
      a) parent_id IS NULL 的活跃 ingredient 分类挂到「食材」L1 分组
         （存量库/旧 preset 产生的行 parent_id 为 NULL，导致管理端食材 tab 为空——根因修复）
      b) 零食/饮品维度节点下的活跃 L3 副本连同其 dish_categories 硬删
         （错误副本不能软删：前端列表按 parent 链过滤但不查 is_active，软删行仍会出现在筛选与树中）
    复制阶段（增量 5 语义）：存量全局标签副本**仅建在主食**对应维度下（零食/饮品由用户自行配置）。
    无存量行且无修正动作 → 打印跳过（幂等出口）。
    """
    from app.models.category import Category
    from app.models.dish import DishCategory

    LEGACY_TAG_TYPES = ("region", "taste", "season")

    async with async_session_factory() as session:
        fixed_ingredients = 0
        removed_copies = 0
        removed_links = 0

        # ===== 修正阶段 a)：无父的活跃 ingredient 挂「食材」分组 =====
        result = await session.execute(
            select(Category).where(Category.type == "group", Category.name == "食材")
        )
        shicai_group = result.scalar_one_or_none()
        if shicai_group:
            result = await session.execute(
                select(Category).where(
                    Category.type == "ingredient",
                    Category.parent_id == None,  # noqa: E711
                    Category.is_active == True,  # noqa: E712
                )
            )
            for c in result.scalars().all():
                c.parent_id = shicai_group.id
                fixed_ingredients += 1

        # ===== 修正阶段 b)：零食/饮品维度下的活跃 L3 副本硬删（先删其 dish_categories 关联） =====
        result = await session.execute(
            select(Category.id).where(Category.type == "group", Category.name.in_(["零食", "饮品"]))
        )
        side_group_ids = [row[0] for row in result.all()]
        if side_group_ids:
            result = await session.execute(
                select(Category.id).where(
                    Category.type == "dimension", Category.parent_id.in_(side_group_ids)
                )
            )
            side_dim_ids = [row[0] for row in result.all()]
            if side_dim_ids:
                result = await session.execute(
                    select(Category).where(
                        Category.parent_id.in_(side_dim_ids),
                        Category.is_active == True,  # noqa: E712
                        Category.type.in_(("region", "cuisine", "taste", "season")),
                    )
                )
                bad_copies = result.scalars().all()
                if bad_copies:
                    bad_ids = [c.id for c in bad_copies]
                    result = await session.execute(
                        select(DishCategory).where(DishCategory.category_id.in_(bad_ids))
                    )
                    for link in result.scalars().all():
                        await session.delete(link)
                        removed_links += 1
                    for c in bad_copies:
                        await session.delete(c)
                        removed_copies += 1

        result = await session.execute(select(Category).where(Category.is_active == True))  # noqa: E712
        active_cats = result.scalars().all()

        # 识别存量行：旧全局标签 + 挂存量 region 的 cuisine
        legacy_tag_ids = set()
        legacy_cuisine_ids = set()
        region_name_by_id = {}
        for c in active_cats:
            if c.type in LEGACY_TAG_TYPES and c.parent_id is None:
                legacy_tag_ids.add(c.id)
                if c.type == "region":
                    region_name_by_id[c.id] = c.name
        for c in active_cats:
            if c.type == "cuisine" and c.parent_id in region_name_by_id:
                legacy_cuisine_ids.add(c.id)

        legacy_ids = legacy_tag_ids | legacy_cuisine_ids
        if not legacy_ids:
            # 无存量行：提交修正阶段的变更（如有）后返回（幂等出口）
            if fixed_ingredients or removed_copies:
                await session.commit()
                print(
                    f"✅ 迁移修正完成: ingredient 挂食材 {fixed_ingredients} 个, "
                    f"清零食/饮品错误副本 {removed_copies} 个 (关联 {removed_links} 条)"
                )
            else:
                print("✅ 无存量平铺标签，迁移跳过")
            return

        # 仅主食的维度映射（增量 5：零食/饮品不再接收副本，由用户自行配置二三级分类）
        result = await session.execute(
            select(Category).where(Category.type == "group", Category.name == "主食")
        )
        zhushi_group = result.scalar_one_or_none()
        dim_map = {}  # 维度名 → dimension_id（仅主食）
        if zhushi_group:
            result = await session.execute(
                select(Category).where(
                    Category.type == "dimension", Category.parent_id == zhushi_group.id
                )
            )
            for d in result.scalars().all():
                dim_map[d.name] = d.id

        # 复制目标：region/taste/season → 主食对应维度；cuisine → 主食.菜系
        copy_targets = []
        for c in active_cats:
            if c.id in legacy_tag_ids:
                dim_name = {"region": "种类", "taste": "口味", "season": "季节"}[c.type]
                target_id = dim_map.get(dim_name)
                if target_id:
                    copy_targets.append((c, target_id))
            elif c.id in legacy_cuisine_ids:
                target_id = dim_map.get("菜系")
                if target_id:
                    copy_targets.append((c, target_id))

        # 已有 (type, name, parent_id) 副本查重集合（含此前迁移产生/管理端新建的节点）
        result = await session.execute(select(Category))
        existing_sig = {(c.type, c.name, c.parent_id) for c in result.scalars().all()}

        # b. 按维度复制副本
        legacy_id_to_copies = {}  # 存量行 id → [副本 id]
        copied = 0
        for src, target_id in copy_targets:
            sig = (src.type, src.name, target_id)
            if sig in existing_sig:
                # 副本已存在（此前迁移/同名牌），复用其 id
                res = await session.execute(
                    select(Category).where(
                        Category.type == src.type,
                        Category.name == src.name,
                        Category.parent_id == target_id,
                    )
                )
                dup = res.scalars().first()
                if dup:
                    legacy_id_to_copies.setdefault(src.id, []).append(dup.id)
                continue
            dup = Category(name=src.name, type=src.type, parent_id=target_id,
                           sort_order=src.sort_order)
            session.add(dup)
            await session.flush()  # 取 dup.id
            existing_sig.add(sig)
            legacy_id_to_copies.setdefault(src.id, []).append(dup.id)
            copied += 1

        # c. 菜品关联复制：指向存量行的 DishCategory → 为每个副本补一条同 dish_id 关联
        result = await session.execute(
            select(DishCategory).where(DishCategory.category_id.in_(legacy_ids))
        )
        legacy_links = result.scalars().all()
        result = await session.execute(select(DishCategory))
        existing_link_pairs = {(dc.dish_id, dc.category_id) for dc in result.scalars().all()}

        copied_links = 0
        for link in legacy_links:
            for copy_id in legacy_id_to_copies.get(link.category_id, []):
                if (link.dish_id, copy_id) not in existing_link_pairs:
                    session.add(DishCategory(dish_id=link.dish_id, category_id=copy_id))
                    existing_link_pairs.add((link.dish_id, copy_id))
                    copied_links += 1

        # d. 清理：删除指向存量行的关联（硬删）；存量行软删（is_active=False，可人工恢复）
        for link in legacy_links:
            await session.delete(link)
        cleaned_categories = 0
        for c in active_cats:
            if c.id in legacy_ids:
                c.is_active = False
                cleaned_categories += 1

        # e. 一次提交（含修正阶段变更）+ 迁移统计
        await session.commit()
        print(
            f"✅ 存量标签迁移完成: 副本 {copied} 个(仅主食), "
            f"菜品关联复制 {copied_links} 条, 软删存量分类 {cleaned_categories} 个, "
            f"清理关联 {len(legacy_links)} 条"
            + (
                f"; 修正: ingredient 挂食材 {fixed_ingredients} 个, "
                f"清零食/饮品错误副本 {removed_copies} 个 (关联 {removed_links} 条)"
                if fixed_ingredients or removed_copies
                else ""
            )
        )


async def create_group_categories():
    """创建最高级分组分类（主食/零食/饮品/食材），按 type+name 幂等。

    与 create_preset_categories() 不同：preset 一旦发现任何分类就整体跳过，
    无法为已有数据库补种 group 分类；本函数逐项按 type=group 的已有名称集合
    判断，缺哪项补哪项（重复调用/重启服务不会重复插入）。
    group 是三级树的 L1（系统预定，不可增改删），无父（parent_id 均为 None）。
    """
    from app.models.category import Category

    preset_groups = ["主食", "零食", "饮品", "食材"]

    async with async_session_factory() as session:
        result = await session.execute(
            select(Category).where(Category.type == "group")
        )
        existing_names = {c.name for c in result.scalars().all()}

        added = 0
        for name in preset_groups:
            if name not in existing_names:
                session.add(Category(name=name, type="group", parent_id=None))
                added += 1

        if added > 0:
            await session.commit()
            print("✅ 分组分类创建成功 (主食/零食/饮品/食材)")
        else:
            print("✅ 分组分类已存在，跳过")


# L2 维度节点预置表：L1 分组名 → 该分组下的维度名列表
# （主食含菜系维度，零食/饮品无菜系；食材分组不参与维度体系）
PRESET_DIMENSIONS = {
    "主食": ["种类", "菜系", "季节", "口味"],
    "零食": ["种类", "季节", "口味"],
    "饮品": ["种类", "季节", "口味"],
}


async def create_dimension_nodes():
    """创建 L2 维度节点（type='dimension'），挂在对应 L1 分组下，幂等按 (type, name, parent_id) 查重。

    三级树结构：L1 分组（type=group）→ L2 维度（type=dimension）→ L3 标签（语义 type）。
    同名维度（如「种类」）在每个分组下独立存在，标签集互不共享。
    """
    from app.models.category import Category

    async with async_session_factory() as session:
        # 取 L1 分组 id 映射
        result = await session.execute(select(Category).where(Category.type == "group"))
        group_ids = {c.name: c.id for c in result.scalars().all()}

        # 查已有维度节点 (name, parent_id) 集合
        result = await session.execute(
            select(Category).where(Category.type == "dimension")
        )
        existing = {(c.name, c.parent_id) for c in result.scalars().all()}

        added = 0
        for group_name, dim_names in PRESET_DIMENSIONS.items():
            parent_id = group_ids.get(group_name)
            if not parent_id:
                print(f"⚠️  L1 分组 {group_name} 不存在，跳过其维度节点")
                continue
            for dim_name in dim_names:
                if (dim_name, parent_id) not in existing:
                    session.add(Category(
                        name=dim_name, type="dimension", parent_id=parent_id
                    ))
                    added += 1

        if added > 0:
            await session.commit()
            print(f"✅ 维度节点创建成功 ({added} 个)")
        else:
            print("✅ 维度节点已存在，跳过")


PRESET_INGREDIENTS = [
    ("猪肉", "肉类", ["鲜肉", "猪五花", "五花肉"]),
    ("排骨", "肉类", ["猪排骨", "肋排", "小排"]),
    ("猪蹄", "肉类", ["猪脚", "猪爪"]),
    ("猪肝", "肉类", []),
    ("猪大肠", "肉类", ["肥肠", "大肠"]),
    ("牛肉", "肉类", ["牛腩", "牛腱"]),
    ("牛百叶", "肉类", ["毛肚"]),
    ("羊肉", "肉类", ["羊腿肉", "羊排"]),
    ("鸡肉", "肉类", ["鸡胸肉", "整鸡"]),
    ("鸡翅", "肉类", ["鸡翅中", "鸡翅根"]),
    ("鸡腿", "肉类", ["大鸡腿"]),
    ("鸡爪", "肉类", ["凤爪", "鸡脚"]),
    ("鸭肉", "肉类", ["鸭胸", "鸭腿"]),
    ("鸭血", "肉类", []),
    ("鸭肠", "肉类", []),
    ("鹅肉", "肉类", []),
    ("五花肉", "肉类", ["肋条肉", "三层肉"]),
    ("里脊肉", "肉类", ["猪里脊", "牛里脊"]),
    ("培根", "肉类", ["烟肉"]),
    ("香肠", "肉类", ["腊肠", "广式香肠"]),
    ("火腿", "肉类", ["金华火腿", "火腿肠"]),
    ("肉末", "肉类", ["肉糜", "肉馅", "绞肉"]),
    ("腊肉", "肉类", ["咸肉"]),
    ("兔肉", "肉类", []),

    ("白菜", "蔬菜", ["大白菜", "小白菜"]),
    ("青菜", "蔬菜", ["小油菜", "上海青"]),
    ("生菜", "蔬菜", []),
    ("菠菜", "蔬菜", ["波菜"]),
    ("芹菜", "蔬菜", ["旱芹"]),
    ("西芹", "蔬菜", ["西洋芹"]),
    ("韭菜", "蔬菜", []),
    ("香菜", "蔬菜", ["芫荽"]),
    ("茼蒿", "蔬菜", ["蒿子杆"]),
    ("空心菜", "蔬菜", ["蕹菜"]),
    ("芥蓝", "蔬菜", []),
    ("油麦菜", "蔬菜", ["莜麦菜"]),
    ("西兰花", "蔬菜", ["花椰菜", "绿花菜"]),
    ("菜花", "蔬菜", ["花菜", "白花菜"]),
    ("西红柿", "蔬菜", ["番茄"]),
    ("黄瓜", "蔬菜", ["青瓜"]),
    ("茄子", "蔬菜", []),
    ("青椒", "蔬菜", ["菜椒", "甜椒"]),
    ("辣椒", "蔬菜", ["小米辣", "尖椒", "杭椒"]),
    ("南瓜", "蔬菜", ["倭瓜"]),
    ("冬瓜", "蔬菜", []),
    ("苦瓜", "蔬菜", ["凉瓜"]),
    ("丝瓜", "蔬菜", []),
    ("西葫芦", "蔬菜", ["角瓜"]),
    ("豆角", "蔬菜", ["四季豆", "长豆角", "扁豆"]),
    ("毛豆", "蔬菜", []),
    ("豇豆", "蔬菜", ["长豆"]),
    ("豌豆", "蔬菜", ["青豆"]),
    ("土豆", "蔬菜", ["马铃薯", "洋芋"]),
    ("红薯", "蔬菜", ["地瓜", "番薯", "山芋"]),
    ("山药", "蔬菜", ["淮山"]),
    ("芋头", "蔬菜", ["芋艿"]),
    ("莲藕", "蔬菜", ["藕", "莲菜"]),
    ("白萝卜", "蔬菜", ["萝卜"]),
    ("胡萝卜", "蔬菜", ["红萝卜", "甘笋"]),
    ("洋葱", "蔬菜", ["圆葱", "葱头"]),
    ("大蒜", "蔬菜", ["蒜", "蒜头"]),
    ("蒜苗", "蔬菜", ["蒜薹", "青蒜"]),
    ("大葱", "蔬菜", ["葱", "老葱"]),
    ("小葱", "蔬菜", ["香葱"]),
    ("生姜", "蔬菜", ["姜"]),
    ("竹笋", "蔬菜", ["春笋", "冬笋"]),
    ("莴笋", "蔬菜", ["莴苣"]),
    ("木耳", "蔬菜", ["黑木耳", "云耳"]),
    ("银耳", "蔬菜", ["白木耳", "雪耳"]),

    ("香菇", "蘑菇", ["冬菇"]),
    ("金针菇", "蘑菇", []),
    ("平菇", "蘑菇", []),
    ("杏鲍菇", "蘑菇", []),
    ("茶树菇", "蘑菇", []),
    ("干香菇", "蘑菇", ["冬菇干"]),
    ("白蘑菇", "蘑菇", ["口蘑"]),

    ("海带", "蔬菜", ["昆布"]),
    ("紫菜", "蔬菜", []),
    ("豆芽", "蔬菜", ["黄豆芽", "绿豆芽"]),
    ("豆腐", "蔬菜", ["老豆腐", "北豆腐"]),
    ("嫩豆腐", "蔬菜", ["南豆腐", "内酯豆腐"]),
    ("豆腐干", "蔬菜", ["豆干", "香干"]),
    ("豆腐皮", "蔬菜", ["千张", "百叶"]),
    ("腐竹", "蔬菜", ["豆腐棍"]),

    ("草鱼", "海鲜", []),
    ("鲤鱼", "海鲜", []),
    ("鲫鱼", "海鲜", []),
    ("鲈鱼", "海鲜", []),
    ("带鱼", "海鲜", ["刀鱼"]),
    ("黄鱼", "海鲜", ["黄花鱼", "大黄鱼"]),
    ("三文鱼", "海鲜", ["鲑鱼"]),
    ("鳕鱼", "海鲜", []),
    ("鲳鱼", "海鲜", ["平鱼"]),
    ("鲢鱼", "海鲜", ["白鲢"]),
    ("黑鱼", "海鲜", ["乌鱼", "蛇头鱼"]),
    ("罗非鱼", "海鲜", ["非洲鲫鱼"]),
    ("对虾", "海鲜", ["大虾", "明虾"]),
    ("基围虾", "海鲜", ["沙虾"]),
    ("虾仁", "海鲜", ["去壳虾"]),
    ("小龙虾", "海鲜", ["克氏原螯虾"]),
    ("蟹", "海鲜", ["螃蟹", "大闸蟹"]),
    ("花蛤", "海鲜", ["蛤蜊", "文蛤"]),
    ("扇贝", "海鲜", ["干贝"]),
    ("生蚝", "海鲜", ["牡蛎", "海蛎子"]),
    ("鲍鱼", "海鲜", []),
    ("鱿鱼", "海鲜", ["枪乌贼"]),
    ("墨鱼", "海鲜", ["乌贼", "墨斗鱼"]),
    ("章鱼", "海鲜", ["八爪鱼", "八带"]),
    ("海参", "海鲜", []),
    ("海蜇", "海鲜", ["水母"]),
    ("蚬子", "海鲜", ["花蚬"]),

    ("苹果", "水果", []),
    ("梨", "水果", ["鸭梨", "雪梨"]),
    ("香蕉", "水果", []),
    ("橙子", "水果", ["脐橙", "甜橙"]),
    ("橘子", "水果", ["柑橘", "桔子"]),
    ("柚子", "水果", ["文旦"]),
    ("柠檬", "水果", []),
    ("草莓", "水果", []),
    ("蓝莓", "水果", []),
    ("葡萄", "水果", []),
    ("西瓜", "水果", []),
    ("哈密瓜", "水果", []),
    ("芒果", "水果", []),
    ("菠萝", "水果", ["凤梨"]),
    ("荔枝", "水果", []),
    ("桂圆", "水果", ["龙眼"]),
    ("猕猴桃", "水果", ["奇异果"]),
    ("石榴", "水果", []),
    ("樱桃", "水果", ["车厘子"]),
    ("桃子", "水果", ["水蜜桃", "毛桃"]),
    ("木瓜", "水果", []),
    ("椰子", "水果", []),
    ("枣", "水果", ["红枣", "大枣"]),

    ("葱", "辅料", ["大葱", "小葱", "香葱"]),
    ("姜", "辅料", ["生姜", "老姜"]),
    ("蒜", "辅料", ["大蒜", "蒜瓣"]),
    ("干辣椒", "辅料", ["干红椒"]),
    ("花椒", "辅料", ["川椒", "蜀椒"]),
    ("八角", "辅料", ["大料", "大茴香"]),
    ("桂皮", "辅料", ["肉桂", "川桂"]),
    ("香叶", "辅料", ["月桂叶", "桂叶"]),
    ("丁香", "辅料", []),
    ("小茴香", "辅料", ["茴香"]),
    ("孜然", "辅料", ["孜然粉"]),
    ("草果", "辅料", []),
    ("山奈", "辅料", ["沙姜"]),
    ("白芷", "辅料", []),
    ("陈皮", "辅料", ["橘子皮"]),
    ("鲜辣椒", "辅料", ["青辣椒", "红尖椒"]),
    ("泡椒", "辅料", ["泡辣椒"]),
    ("花椒油", "辅料", []),
    ("辣椒油", "辅料", ["红油"]),
    ("芝麻", "辅料", ["白芝麻", "黑芝麻"]),
    ("豆豉", "辅料", ["黑豆豉"]),
    ("腐乳", "辅料", ["豆腐乳", "红腐乳"]),
    ("豆瓣酱", "辅料", ["郫县豆瓣"]),
    ("甜面酱", "辅料", []),
    ("柱侯酱", "辅料", []),
    ("虾皮", "辅料", []),
    ("紫苏", "辅料", []),
    ("薄荷", "辅料", []),
    ("枸杞", "辅料", ["枸杞子"]),
    ("当归", "辅料", []),
    ("党参", "辅料", []),
    ("黄芪", "辅料", []),
    ("山楂干", "辅料", ["干山楂"]),
    ("罗汉果", "辅料", []),
    ("青花椒", "辅料", ["藤椒"]),
    ("白蔻", "辅料", ["白豆蔻"]),
    ("牛奶", "辅料", ["鲜奶"]),
    ("淡奶油", "辅料", ["淡忌廉", "鲜奶油"]),
    ("干木耳", "辅料", []),
    ("虾米", "辅料", ["海米", "金钩"]),
    ("干贝", "辅料", ["瑶柱"]),

    ("盐", "调味品", ["食盐", "精盐"]),
    ("白糖", "调味品", ["白砂糖"]),
    ("冰糖", "调味品", []),
    ("红糖", "调味品", ["黑糖"]),
    ("酱油", "调味品", ["生抽", "老抽"]),
    ("生抽", "调味品", ["淡酱油"]),
    ("老抽", "调味品", ["浓酱油"]),
    ("醋", "调味品", ["陈醋", "米醋"]),
    ("料酒", "调味品", ["黄酒", "绍兴酒"]),
    ("蚝油", "调味品", []),
    ("鸡精", "调味品", ["鸡粉"]),
    ("味精", "调味品", ["味素"]),
    ("番茄酱", "调味品", []),
    ("辣椒酱", "调味品", ["辣酱"]),
    ("芝麻酱", "调味品", ["麻酱"]),
    ("花生酱", "调味品", []),
    ("沙茶酱", "调味品", []),
    ("沙拉酱", "调味品", ["蛋黄酱"]),
    ("花生油", "调味品", []),
    ("菜籽油", "调味品", []),
    ("大豆油", "调味品", ["豆油"]),
    ("玉米油", "调味品", []),
    ("橄榄油", "调味品", []),
    ("猪油", "调味品", ["大油", "荤油"]),
    ("香油", "调味品", ["芝麻油", "麻油"]),
    ("十三香", "调味品", []),
    ("五香粉", "调味品", []),
    ("胡椒粉", "调味品", ["白胡椒", "黑胡椒"]),
    ("辣椒粉", "调味品", ["辣椒面"]),
    ("孜然粉", "调味品", []),
    ("咖喱粉", "调味品", ["咖喱"]),
    ("孜然粒", "调味品", []),
    ("淀粉", "调味品", ["生粉", "太白粉", "玉米淀粉"]),
    ("面粉", "调味品", ["小麦粉"]),
    ("糯米粉", "调味品", []),
    ("面包糠", "调味品", []),
    ("泡打粉", "调味品", ["发酵粉"]),
    ("酵母", "调味品", ["酵母粉"]),
    ("蜂蜜", "调味品", []),
    ("黄油", "调味品", ["牛油"]),
    ("黑胡椒", "调味品", ["黑胡椒粒", "黑胡椒粉"]),
]


async def create_preset_ingredients():
    from app.models.ingredient import Ingredient, IngredientAlias

    async with async_session_factory() as session:
        result = await session.execute(select(Ingredient))
        existing = result.scalars().first()

        if existing:
            print("✅ 食材数据已存在，跳过初始化")
            return

        for name, category, aliases in PRESET_INGREDIENTS:
            ingredient = Ingredient(name=name, category=category)
            session.add(ingredient)
            await session.flush()

            for alias in aliases:
                if alias.strip():
                    session.add(IngredientAlias(ingredient_id=ingredient.id, alias=alias.strip()))

        await session.commit()
        print(f"✅ 预设食材数据创建成功 ({len(PRESET_INGREDIENTS)} 个食材)")


async def create_seed_test_dishes():
    """
    注入 8 道测试菜品（食谱×介绍×图片 的 2³ = 8 种组合）。

    仅在开发环境生效（通过 ENVIRONMENT=development 或 AUTO_SEED_DEMO_DISHES=1 触发）。
    production 默认跳过。幂等：检测已存在的 [1]..[8] 前缀名称后跳过。
    """
    # D-DATA01-01: 环境变量守卫 - production 默认不注入
    if not (
        os.environ.get("ENVIRONMENT") == "development"
        or os.environ.get("AUTO_SEED_DEMO_DISHES") == "1"
    ):
        return

    # D-DATA01-03: 固定种子 - 保证 dev 环境每次 8 道菜品状态一致（截图可复现）
    rng = random.Random(42)

    from app.models.dish import Dish, DishCategory
    from app.models.category import Category
    from app.models.user import User
    from sqlalchemy import select

    async with async_session_factory() as session:
        # 找到默认 admin (D-DATA01-02)
        admin_res = await session.execute(
            select(User).where(User.username == "admin")
        )
        admin = admin_res.scalar_one_or_none()
        if not admin:
            print("⚠️  默认 admin 不存在，跳过 seed 测试菜品")
            return

        # 找一个 region 分类作为默认分类 (D-DATA01-04)：三级树版 — 查「主食.种类」维度下的 L3 region 标签
        from sqlalchemy import and_ as _and
        result = await session.execute(
            select(Category).where(Category.type == "group", Category.name == "主食")
        )
        zhushi = result.scalar_one_or_none()
        region_res = await session.execute(
            select(Category).where(
                Category.type == "dimension",
                Category.name == "种类",
                Category.parent_id == (zhushi.id if zhushi else None),
            )
        )
        zhushi_kind = region_res.scalar_one_or_none()
        regions = []
        if zhushi_kind:
            result = await session.execute(
                select(Category).where(
                    _and(Category.type == "region", Category.parent_id == zhushi_kind.id)
                )
            )
            regions = result.scalars().all()
        # 随机关联的 L1 分组（主食/零食/饮品），保证测试菜品出现在分组菜单
        group_res = await session.execute(
            select(Category).where(
                Category.type == "group", Category.name.in_(["主食", "零食", "饮品"])
            )
        )
        l1_groups = group_res.scalars().all()
        if not regions or not l1_groups:
            print("⚠️  主食.种类 标签或分组分类不存在，跳过 seed 测试菜品")
            return

        # D-DATA01-02: 8 个组合定义（recipe × description × image 的 2³ 矩阵）
        combinations = [
            {"recipe": True,  "description": True,  "image": True},
            {"recipe": True,  "description": True,  "image": False},
            {"recipe": True,  "description": False, "image": True},
            {"recipe": True,  "description": False, "image": False},
            {"recipe": False, "description": True,  "image": True},
            {"recipe": False, "description": True,  "image": False},
            {"recipe": False, "description": False, "image": True},
            {"recipe": False, "description": False, "image": False},
        ]

        # 幂等：检测已存在的 seed 行（按 name 前缀匹配）
        existing_res = await session.execute(
            select(Dish.name).where(Dish.name.like("测试菜品 %"))
        )
        existing_names = {row[0] for row in existing_res.all()}
        if len(existing_names) >= 8:
            print(f"✅ 测试菜品已存在 ({len(existing_names)} 道)，跳过 seed")
            return

        flags = ["有食谱", "无食谱"]
        descs = ["有介绍", "无介绍"]
        imgs = ["有图", "无图"]

        for idx, combo in enumerate(combinations, start=1):
            label = f"测试菜品 {idx} · {flags[0 if combo['recipe'] else 1]}{descs[0 if combo['description'] else 1]}{imgs[0 if combo['image'] else 1]}"
            if label in existing_names:
                continue  # 单条已存在则跳过（partial-failure 兼容）

            dish = Dish(
                name=label,
                description=f"测试菜品 {idx} 的介绍文字" if combo["description"] else None,
                recipe=f"# 食谱 {idx}\n食材：...\n步骤：..." if combo["recipe"] else None,
                image_url="https://via.placeholder.com/400x300?text=Test+Dish+" + str(idx) if combo["image"] else None,
                status=rng.choice(["published", "draft"]),
                is_popular=rng.choice([True, False]),
                is_semifinished=rng.choice([True, False]),
                created_by=admin.id,
            )
            session.add(dish)
            await session.flush()  # flush to get dish.id

            # 关联一个「主食.种类」下的 L3 region 标签 + 随机一个 L1 分组（三级树）
            cat = rng.choice(regions)
            session.add(DishCategory(dish_id=dish.id, category_id=cat.id))
            group = rng.choice(l1_groups)
            session.add(DishCategory(dish_id=dish.id, category_id=group.id))

        await session.commit()
        print(f"✅ Seed 测试菜品注入完成（{len(combinations)} 道）")
