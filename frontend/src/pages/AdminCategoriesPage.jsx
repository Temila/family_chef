import { useState, useEffect, useCallback } from 'react';
import { useToast } from '../contexts/ToastContext';
import { useCategories } from '../contexts/CategoriesContext';
import api from '../api/client';
import Header from '../components/Header';
import BottomBar from '../components/BottomBar';
import Loading from '../components/Loading';
import EmptyState from '../components/EmptyState';
import Card from '../components/primitives/Card';
import Input from '../components/primitives/Input';
import Button from '../components/primitives/Button';
import Chip from '../components/primitives/Chip';
import Modal from '../components/composites/Modal';
import Icon from '../components/primitives/Icon';

// 维度名 → L3 标签语义 type 映射（维度下新增标签时按所属维度决定 type）
const DIMENSION_TYPE_MAP = {
  '种类': 'region',
  '菜系': 'cuisine',
  '口味': 'taste',
  '季节': 'season',
};

export default function AdminCategoriesPage() {
  const { showToast } = useToast();
  const { getTypeMeta, reload } = useCategories();

  const [allCategories, setAllCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  // L1 分组 tab（主食/零食/饮品/食材，系统预定不可增改删——后端守卫同步拦截）
  const [activeGroupId, setActiveGroupId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  // 新建模式二选一：'dimension'（分组下新增维度）| 'tag'（维度下新增标签）
  const [modalMode, setModalMode] = useState('tag');
  // 维度卡片三级标签展开/收起状态（Set<dimensionId>，默认收起；切换分组 tab 时重置）
  const [expandedDims, setExpandedDims] = useState(() => new Set());
  // 新建目标的父节点 id（维度模式下为 L1 分组 id；标签模式下为 L2 维度 id）
  const [modalParentId, setModalParentId] = useState(null);
  const [form, setForm] = useState({ name: '', sort_order: 0 });

  const loadAllCategories = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getCategories();
      setAllCategories(res.items || []);
    } catch {
      showToast('加载分类失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    // queueMicrotask 规避 set-state-in-effect
    queueMicrotask(() => { loadAllCategories(); });
  }, [loadAllCategories]);

  // 首次加载后默认选中第一个分组 tab
  useEffect(() => {
    if (activeGroupId === null && allCategories.length > 0) {
      const firstGroup = allCategories.find(c => c.type === 'group');
      if (firstGroup) setActiveGroupId(firstGroup.id);
    }
  }, [allCategories, activeGroupId]);

  // L1 分组 tabs 数据源（主食/零食/饮品/食材）
  const groups = allCategories.filter(c => c.type === 'group');
  const activeGroup = groups.find(g => g.id === activeGroupId) || null;
  const isIngredientTab = activeGroup?.name === '食材';

  // 当前分组下的 L2 维度分区（食材分组无维度体系）
  const dimensions = activeGroupId
    ? allCategories.filter(c => c.type === 'dimension' && c.parent_id === activeGroupId)
    : [];
  // 食材 tab 的子级（type='ingredient' 保持，平铺管理）
  const ingredientChildren = activeGroupId
    ? allCategories.filter(c => c.parent_id === activeGroupId)
    : [];

  const openCreateDimension = () => {
    setEditingItem(null);
    setModalMode('dimension');
    setModalParentId(activeGroupId);
    setForm({ name: '', sort_order: 0 });
    setShowModal(true);
  };

  const openCreateTag = (dim) => {
    setEditingItem(null);
    setModalMode('tag');
    setModalParentId(dim.id);
    setForm({ name: '', sort_order: 0 });
    // 新增标签时自动展开该维度，保存后立即可见
    setExpandedDims(prev => new Set(prev).add(dim.id));
    setShowModal(true);
  };

  // 维度三级标签展开/收起切换
  const toggleDimExpand = (dimId) => {
    setExpandedDims(prev => {
      const next = new Set(prev);
      if (next.has(dimId)) {
        next.delete(dimId);
      } else {
        next.add(dimId);
      }
      return next;
    });
  };

  const openEdit = (item) => {
    setEditingItem(item);
    setForm({
      name: item.name,
      sort_order: item.sort_order || 0,
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      showToast('请输入名称', 'error');
      return;
    }
    try {
      if (editingItem) {
        // 编辑模式仅允许改 name/sort_order（type/parent 锁定不提交）
        await api.updateCategory(editingItem.id, {
          name: form.name,
          sort_order: form.sort_order || 0,
        });
        showToast('更新成功');
      } else if (modalMode === 'dimension') {
        await api.createCategory({
          name: form.name,
          type: 'dimension',
          parent_id: modalParentId,
          sort_order: form.sort_order || 0,
        });
        showToast('创建成功');
      } else {
        // 维度下新增标签：type 按所属维度映射（种类→region、菜系→cuisine、口味→taste、季节→season）
        const dim = allCategories.find(c => c.id === modalParentId);
        const tagType = DIMENSION_TYPE_MAP[dim?.name];
        if (!tagType) {
          showToast('该维度暂不支持新增标签', 'error');
          return;
        }
        await api.createCategory({
          name: form.name,
          type: tagType,
          parent_id: modalParentId,
          sort_order: form.sort_order || 0,
        });
        showToast('创建成功');
      }
      setShowModal(false);
      reload();
      loadAllCategories();
    } catch (err) {
      showToast(err.message || '操作失败', 'error');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('确定删除该分类？')) return;
    try {
      await api.deleteCategory(id);
      showToast('删除成功');
      reload();
      loadAllCategories();
    } catch (err) {
      showToast(err.message || '删除失败', 'error');
    }
  };

  // 该节点下是否有子级（维度有子级时禁删——后端子分类检查同步兜底）
  const hasChildren = (id) => allCategories.some(c => c.parent_id === id);

  return (
    <div className="page-container">
      <Header
        title="分类管理"
        actions={
          !isIngredientTab && activeGroupId ? (
            <div className="header-action-bar" style={{ display: 'flex', gap: 'var(--md-spacing-2)'}}>
              <Button variant="filled" size="sm" onClick={openCreateDimension}>+ 新增维度</Button>
            </div>
          ) : isIngredientTab ? (
            <div className="header-action-bar" style={{ display: 'flex', gap: 'var(--md-spacing-2)'}}>
              <Button variant="filled" size="sm" onClick={() => { setEditingItem(null); setModalMode('tag'); setModalParentId(activeGroupId); setForm({ name: '', sort_order: 0 }); setShowModal(true); }}>+ 添加</Button>
            </div>
          ) : null
        }
      />

      {/* L1 分组 tabs：纯切换，无任何增改删控件（L1 系统预定） */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)', padding: '0 var(--md-spacing-4) var(--md-spacing-3)'}}>
        {groups.map(g => (
          <Chip variant="filter" selected={activeGroupId === g.id}
            key={g.id}

            onClick={() => { setActiveGroupId(g.id); setExpandedDims(new Set()); }}
          >
            {g.name}
          </Chip>
        ))}
      </div>

      {loading ? (
        <Loading />
      ) : !activeGroup ? (
        <EmptyState icon="folder" text="暂无分组数据" />
      ) : isIngredientTab ? (
        /* 食材 tab：平铺子级管理，无第三级标签入口 */
        <section className="section pt-0 pc-content-area">
          <div style={{ fontSize: '0.8rem', color: 'var(--md-color-on-surface-variant)', marginBottom: 'var(--md-spacing-2)' }}>
            食材分类无第三级标签
          </div>
          {ingredientChildren.length === 0 ? (
            <EmptyState icon="folder" text="暂无食材分类" />
          ) : (
            <div className="mobile-card-list">
              {ingredientChildren.map(item => (
                <Card key={item.id} variant="elevated" style={{ marginBottom: 'var(--md-spacing-2)'}}>
                  <div className="flex items-center gap-3 mb-4">
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--md-color-on-surface-variant)' }}>
                        {getTypeMeta(item.type).label}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <Button variant="outlined" size="sm" className="flex-1" onClick={() => openEdit(item)}>编辑</Button>
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() => handleDelete(item.id)}
                      style={{ borderColor: 'var(--md-color-error)', color: 'var(--md-color-error)' }}
                    >
                      删除
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      ) : (
        /* 主食/零食/饮品 tab：按维度分区管理（L2 维度 → L3 标签） */
        <section className="section pt-0 pc-content-area">
          {dimensions.length === 0 ? (
            <EmptyState icon="folder" text="该分组暂无维度，点击右上角新增" />
          ) : dimensions.map(dim => {
            const children = allCategories.filter(c => c.parent_id === dim.id);
            const isExpanded = expandedDims.has(dim.id);
            return (
            <Card key={dim.id} variant="elevated" style={{ marginBottom: 'var(--md-spacing-3)'}}>
              {/* 头部行：[维度名] … [+ 新增标签] [编辑] [删除] */}
              <div className="flex items-center gap-3 mb-4">
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 'var(--md-spacing-2)' }}>
                  <span style={{ fontSize: '0.95rem', fontWeight: 600 }}>{dim.name}</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--md-color-on-surface-variant)' }}>维度</span>
                </div>
                <Button variant="tonal" size="sm" onClick={() => openCreateTag(dim)}>+ 新增标签</Button>
                <Button variant="outlined" size="sm" onClick={() => openEdit(dim)}>编辑</Button>
                <Button
                  variant="outlined"
                  size="sm"
                  disabled={hasChildren(dim.id)}
                  title={hasChildren(dim.id) ? '该维度下有标签，无法删除' : '删除维度'}
                  onClick={() => {
                    if (hasChildren(dim.id)) {
                      showToast('该维度下有标签，无法删除', 'error');
                      return;
                    }
                    handleDelete(dim.id);
                  }}
                  style={hasChildren(dim.id) ? { opacity: 0.5 } : { borderColor: 'var(--md-color-error)', color: 'var(--md-color-error)' }}
                >
                  删除
                </Button>
              </div>

              {children.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--md-color-on-surface-variant)', marginBottom: 'var(--md-spacing-2)' }}>
                  暂无标签
                </div>
              ) : (
                <>
                  {/* 展开/收起控件：默认收起，N=该维度下标签数 */}
                  <Button variant="tonal" size="sm" onClick={() => toggleDimExpand(dim.id)}>
                    {isExpanded ? '收起 ▲' : `展开(${children.length}) ▼`}
                  </Button>
                  {isExpanded && (
                    <div className="mobile-card-list" style={{ marginTop: 'var(--md-spacing-2)' }}>
                      {children.map(item => (
                        <div key={item.id} className="flex items-center gap-3" style={{ padding: 'var(--md-spacing-2) 0', borderTop: '1px solid var(--md-color-outline-variant)' }}>
                          <div style={{ flex: 1, fontSize: '0.9rem' }}>{item.name}</div>
                          <Button variant="outlined" size="sm" onClick={() => openEdit(item)}>编辑</Button>
                          <Button
                            variant="outlined"
                            size="sm"
                            onClick={() => handleDelete(item.id)}
                            style={{ borderColor: 'var(--md-color-error)', color: 'var(--md-color-error)' }}
                          >
                            删除
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </Card>
            );
          })}
        </section>
      )}

      {showModal && (
        <Modal
          open
          onClose={() => setShowModal(false)}
          title={
            editingItem
              ? '编辑分类'
              : modalMode === 'dimension'
                ? '新增维度'
                : isIngredientTab ? '添加食材分类' : '新增标签'
          }
          actions={[
            <Button key="cancel" variant="tonal" onClick={() => setShowModal(false)}>取消</Button>,
            <Button key="save" variant="filled" onClick={handleSave}>保存</Button>,
          ]}
        >
          <Input
            label="名称 *"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="输入分类名称"
          />
          {/* 新建模式的固定归属提示（type/parent 由入口决定，不可改）；编辑模式锁定归属 */}
          {!editingItem && modalMode === 'dimension' && (
            <div style={{ marginBottom: 'var(--md-spacing-4)', fontSize: '0.85rem', color: 'var(--md-color-on-surface-variant)' }}>
              归属分组：{activeGroup?.name ?? '-'}
            </div>
          )}
          {!editingItem && modalMode === 'tag' && !isIngredientTab && (
            <div style={{ marginBottom: 'var(--md-spacing-4)', fontSize: '0.85rem', color: 'var(--md-color-on-surface-variant)' }}>
              归属维度：{allCategories.find(c => c.id === modalParentId)?.name ?? '-'}
            </div>
          )}
          <Input
            label="排序（数字越小越靠前）"
            type="number"
            value={form.sort_order}
            onChange={(e) => setForm({ ...form, sort_order: parseInt(e.target.value) || 0 })}
          />
        </Modal>
      )}

      <BottomBar />
    </div>
  );
}
