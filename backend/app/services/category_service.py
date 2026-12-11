"""分类服务"""
from typing import Optional, List
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.category import Category


class CategoryService:
    """分类服务"""

    @staticmethod
    def _validate_parent_for_type(parent: Optional["Category"], category_type: str) -> None:
        """三级树 parent 类型守卫（create/update 共用，ValueError → 路由 400）。

        - 任何分类不得挂在食材分类（type=ingredient）下
        - 维度（type=dimension）必须挂在主食/零食/饮品分组（食材分组无维度体系）
        - 标签（region/cuisine/taste/season）必须挂在维度节点下
        """
        if parent and parent.type == "ingredient":
            raise ValueError("食材分类下不允许创建子分类")
        if category_type == "dimension":
            if not parent or parent.type != "group" or parent.name == "食材":
                raise ValueError("维度必须归属主食/零食/饮品分组")
        if category_type in ("region", "cuisine", "taste", "season"):
            if not parent or parent.type != "dimension":
                raise ValueError("标签必须归属维度分类")

    @staticmethod
    async def get_category_by_id(db: AsyncSession, category_id: int) -> Optional[Category]:
        """根据 ID 获取分类"""
        result = await db.execute(
            select(Category).where(Category.id == category_id)
        )
        return result.scalar_one_or_none()
    
    @staticmethod
    async def list_categories(
        db: AsyncSession,
        category_type: Optional[str] = None,
        is_active: Optional[bool] = None,
    ) -> List[Category]:
        """查询分类列表"""
        query = select(Category)
        
        if category_type:
            query = query.where(Category.type == category_type)
        if is_active is not None:
            query = query.where(Category.is_active == is_active)
        
        query = query.order_by(Category.sort_order, Category.name)
        
        result = await db.execute(query)
        return list(result.scalars().all())
    
    @staticmethod
    async def get_category_tree(db: AsyncSession, category_type: Optional[str] = None) -> List[dict]:
        """获取分类树形结构"""
        categories = await CategoryService.list_categories(db, category_type)
        
        # 构建树形结构
        category_dict = {}
        roots = []
        
        for cat in categories:
            category_dict[cat.id] = {
                "id": cat.id,
                "name": cat.name,
                "type": cat.type,
                "parent_id": cat.parent_id,
                "sort_order": cat.sort_order,
                "is_active": cat.is_active,
                "children": [],
            }
        
        for cat_id, cat_data in category_dict.items():
            if cat_data["parent_id"] is None:
                roots.append(cat_data)
            else:
                parent = category_dict.get(cat_data["parent_id"])
                if parent:
                    parent["children"].append(cat_data)
        
        return roots
    
    @staticmethod
    async def create_category(
        db: AsyncSession,
        name: str,
        category_type: str,
        parent_id: Optional[int] = None,
        sort_order: int = 0,
    ) -> Category:
        """创建分类"""
        # 守卫：分组分类（主食/零食/饮品/食材）由系统 seed 管理，不允许手动创建
        if category_type == "group":
            raise ValueError("分组分类由系统管理，不允许手动创建")

        # 三级树 parent 校验（存在性 + 类型规则）
        parent = None
        if parent_id:
            parent = await CategoryService.get_category_by_id(db, parent_id)
            if not parent:
                raise ValueError(f"父分类 {parent_id} 不存在")
        CategoryService._validate_parent_for_type(parent, category_type)

        category = Category(
            name=name,
            type=category_type,
            parent_id=parent_id,
            sort_order=sort_order,
        )
        db.add(category)
        await db.flush()
        await db.refresh(category)
        return category
    
    @staticmethod
    async def update_category(
        db: AsyncSession,
        category_id: int,
        name: Optional[str] = None,
        category_type: Optional[str] = None,
        parent_id: Optional[int] = None,
        sort_order: Optional[int] = None,
        is_active: Optional[bool] = None,
    ) -> Optional[Category]:
        """更新分类"""
        category = await CategoryService.get_category_by_id(db, category_id)
        if not category:
            return None

        # 守卫：分组分类由系统 seed 管理，不允许手动修改
        if category.type == "group":
            raise ValueError("分组分类由系统管理，不允许修改")
        # 守卫：不允许把其他分类改为 group 类型（分组只能由 seed 产生）
        if category_type == "group":
            raise ValueError("不允许将分类改为分组类型")

        # 三级树守卫：请求变更 parent_id 时按 create 同款规则校验新 parent 类型
        # （final_type 取请求值，未变更时取现有 type；parent_id 显式传空同样走校验，标签不允许无父）
        final_type = category_type if category_type is not None else category.type
        new_parent = None
        if parent_id is not None:
            if parent_id:
                new_parent = await CategoryService.get_category_by_id(db, parent_id)
                if not new_parent:
                    raise ValueError(f"父分类 {parent_id} 不存在")
            CategoryService._validate_parent_for_type(new_parent, final_type)

        if name is not None:
            category.name = name
        if category_type is not None:
            category.type = category_type
        if parent_id is not None:
            category.parent_id = parent_id
        if sort_order is not None:
            category.sort_order = sort_order
        if is_active is not None:
            category.is_active = is_active
        
        await db.flush()
        await db.refresh(category)
        return category
    
    @staticmethod
    async def delete_category(db: AsyncSession, category_id: int) -> bool:
        """删除分类（软删除）"""
        category = await CategoryService.get_category_by_id(db, category_id)
        if not category:
            return False

        # 守卫：分组分类由系统 seed 管理，不允许删除
        if category.type == "group":
            raise ValueError("分组分类由系统管理，不允许删除")

        # 检查是否有子分类
        result = await db.execute(
            select(Category).where(Category.parent_id == category_id)
        )
        children = result.scalars().all()
        if children:
            raise ValueError("该分类下有子分类，无法删除")
        
        category.is_active = False
        await db.flush()
        return True


# 全局分类服务实例
category_service = CategoryService()
