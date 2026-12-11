"""分类模型"""
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship
from app.database import Base

class Category(Base):
    __tablename__ = "categories"
    
    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(50), nullable=False)
    type = Column(String(20), nullable=False)
    parent_id = Column(Integer, ForeignKey("categories.id"))
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, nullable=False, server_default=func.now())
    
    # 修正说明：旧写法 `children = relationship("Category", backref="parent", remote_side=[id])`
    # 方向颠倒（remote_side=[id] 使 .children 实际返回父对象）。三级树（L1 分组→L2 维度→L3 标签）
    # 依赖正确的 parent/children 方向；服务端无旧属性引用（category_service 手工按 parent_id 建树）。
    parent = relationship("Category", remote_side=[id], backref="children")
