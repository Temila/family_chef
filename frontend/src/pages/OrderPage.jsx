import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useCategories } from '../contexts/CategoriesContext';
import api from '../api/client';
import Header from '../components/Header';
import BottomBar from '../components/BottomBar';
import Card from '../components/primitives/Card';
import Loading from '../components/Loading';
import EmptyState from '../components/EmptyState';
import Button from '../components/primitives/Button';
import Badge from '../components/primitives/Badge';
import IconButton from '../components/primitives/IconButton';
import Icon from '../components/primitives/Icon';
import Chip from '../components/primitives/Chip';
import Modal from '../components/composites/Modal';
import Sheet from '../components/composites/Sheet';

// 点菜入口页静态配置：意图文案 → 分组分类名（按 name 与后端 seed 的 group 分类匹配，
// 找不到对应分类时该按钮不渲染；「我全都要」始终渲染）
const ENTRY_GROUPS = [
  { name: '主食', label: '我饿了', icon: 'ramen-dining' },
  { name: '零食', label: '我馋了', icon: 'cookie' },
  { name: '饮品', label: '我渴了', icon: 'local-cafe' },
];

export default function OrderPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { getByType, getTypeMeta, categoryTypes } = useCategories();

  const isAdmin = user?.role === 'admin';

  const regions = getByType('region');
  const cuisines = getByType('cuisine');
  // group 为入口页专用分组维度，不进高级筛选面板
  const filterTypes = useMemo(() => categoryTypes().filter(t => !['ingredient', 'cuisine', 'region', 'group'].includes(t.key)), [categoryTypes]);

  const [dishes, setDishes] = useState([]);
  const [cart, setCart] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [total, setTotal] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [cartExpanded, setCartExpanded] = useState(false);
  const [mealDate, setMealDate] = useState('');
  const [mealType, setMealType] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [selectedCuisine, setSelectedCuisine] = useState(null);
  const [selectedFilters, setSelectedFilters] = useState({});
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState('name');

  const [showFilters, setShowFilters] = useState(false);

  // 入口页状态机：'pick' 选分组入口 → 'browse' 分组菜单（服务端 groups 筛选）
  const [stage, setStage] = useState('pick');
  const [activeGroupId, setActiveGroupId] = useState(null);
  const groups = getByType('group');
  const currentGroupName = activeGroupId
    ? (groups.find(g => g.id === activeGroupId)?.name ?? '全部菜品')
    : '全部菜品';

  const [showChefPicker, setShowChefPicker] = useState(false);
  const [chefPickerDish, setChefPickerDish] = useState(null);
  const [chefPickerChefs, setChefPickerChefs] = useState([]);

  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const observer = useRef();
  const lastDishRef = useCallback(node => {
    if (loadingMore) return;
    if (observer.current) observer.current.disconnect();
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMore) {
        setPage(prev => prev + 1);
      }
    });
    if (node) observer.current.observe(node);
  }, [loadingMore, hasMore]);

  const buildParams = useCallback((pageNum) => {
    const params = { page: pageNum, page_size: 20 };
    if (searchQuery) params.search = searchQuery;
    if (selectedRegion) params.regions = [selectedRegion];
    if (selectedCuisine) params.cuisines = [selectedCuisine];
    for (const t of filterTypes) {
      const ids = selectedFilters[t.key] || [];
      if (ids.length > 0) params[t.key + 's'] = ids;
    }
    // 入口页选择的分组（主食/零食/饮品）走服务端 groups 筛选参数
    if (activeGroupId) params.groups = [activeGroupId];
    if (favoritesOnly) params.favorites_only = true;
    if (sortBy) params.sort = sortBy;
    return params;
  }, [searchQuery, selectedRegion, selectedCuisine, filterTypes, selectedFilters, activeGroupId, favoritesOnly, sortBy]);

  const loadDishes = useCallback(async () => {
    try {
      setLoading(true);
      setPage(1);
      const res = await api.getDishes(buildParams(1));
      setDishes(res.items || []);
      setTotal(res.total || 0);
      setHasMore((res.items || []).length >= 20);
    } catch {
      showToast('加载菜品失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [buildParams, showToast]);

  const loadMoreDishes = useCallback(async () => {
    try {
      setLoadingMore(true);
      const res = await api.getDishes(buildParams(page));
      const newItems = res.items || [];
      setDishes(prev => [...prev, ...newItems]);
      setHasMore(newItems.length >= 20);
    } catch {
      showToast('加载更多失败', 'error');
    } finally {
      setLoadingMore(false);
    }
  }, [page, buildParams, showToast]);

  const loadCart = useCallback(() => {
    const saved = localStorage.getItem('fc_cart');
    setCart(saved ? JSON.parse(saved) : []);
  }, []);

  // 用 ref 持有最新 loadMoreDishes，使下方分页 effect 仅依赖 page，
  // 避免筛选条件变化时（loadMoreDishes 重建）误触发"加载更多"。
  const loadMoreDishesRef = useRef(loadMoreDishes);
  useEffect(() => {
    loadMoreDishesRef.current = loadMoreDishes;
  });

  useEffect(() => {
    // queueMicrotask 规避 set-state-in-effect
    queueMicrotask(() => { loadCart(); });
  }, [loadCart]);

  useEffect(() => {
    // queueMicrotask 规避 set-state-in-effect
    queueMicrotask(() => { loadDishes(); });
  }, [loadDishes]);

  useEffect(() => {
    if (page <= 1) return;
    // queueMicrotask 规避 set-state-in-effect
    queueMicrotask(() => { loadMoreDishesRef.current(); });
  }, [page]);

  const saveCart = (newCart) => {
    setCart(newCart);
    localStorage.setItem('fc_cart', JSON.stringify(newCart));
  };

  const getPublishedChefs = (dish) => {
    return (dish.chefs || []).filter(c => c.publish_status === 'published');
  };

  const handleAddToCart = (dish) => {
    const published = getPublishedChefs(dish);
    if (published.length === 0) {
      showToast('该菜品暂无厨师上架', 'error');
      return;
    }
    if (published.length === 1) {
      addDishToCart(dish, published[0]);
    } else {
      setChefPickerDish(dish);
      setChefPickerChefs(published);
      setShowChefPicker(true);
    }
  };

  const addDishToCart = (dish, chef) => {
    const newCart = [...cart];
    const key = `${dish.id}_${chef.id}`;
    const existing = newCart.find(item => item.cart_key === key);
    if (existing) {
      existing.quantity += 1;
    } else {
      newCart.push({
        cart_key: key,
        dish_id: dish.id,
        dish_name: dish.name,
        chef_id: chef.id,
        chef_name: chef.display_name || chef.username,
        quantity: 1,
      });
    }
    saveCart(newCart);
    showToast(`已添加 ${dish.name}（${chef.display_name || chef.username}）`);
  };

  const removeFromCart = (cartKey) => {
    saveCart(cart.filter(item => item.cart_key !== cartKey));
  };

  const updateQuantity = (cartKey, delta) => {
    const newCart = cart.map(item => {
      if (item.cart_key === cartKey) {
        const newQty = item.quantity + delta;
        return newQty > 0 ? { ...item, quantity: newQty } : null;
      }
      return item;
    }).filter(Boolean);
    saveCart(newCart);
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const getDefaultMeal = () => {
    const now = new Date();
    const h = now.getHours();
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (h >= 7 && h < 12) return { date: fmt(now), type: 'lunch' };
    if (h >= 12 && h < 18) return { date: fmt(now), type: 'dinner' };
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return { date: fmt(tomorrow), type: 'breakfast' };
  };

  const handleConfirmOrder = () => {
    if (cart.length === 0) {
      showToast('购物车为空', 'error');
      return;
    }
    const defaultMeal = getDefaultMeal();
    setMealDate(defaultMeal.date);
    setMealType(defaultMeal.type);
    setShowConfirmModal(true);
  };

  const handleSubmitOrder = async () => {
    if (!mealDate || !mealType) {
      showToast('请选择用餐时间', 'error');
      return;
    }
    try {
      setSubmitting(true);
      const orders = await api.createOrder({
        items: cart.map(item => ({
          dish_id: item.dish_id,
          quantity: item.quantity,
          chef_id: item.chef_id,
        })),
        meal_date: mealDate,
        meal_type: mealType,
      });
      saveCart([]);
      setShowConfirmModal(false);
      const count = orders.length;
      const message = `订单提交成功！${count > 1 ? `已拆分为 ${count} 个订单` : ''}，已通知厨师`;
      // D-SNACK-01: 仅在单个订单且响应含 id 时暴露"查看详情"（多订单走列表页）
      if (count === 1 && orders[0]?.id) {
        showToast(message, {
          action: {
            label: '查看详情',
            onClick: () => navigate(`/orders/${orders[0].id}`),
          },
        });
      } else {
        showToast(message);
      }
      navigate('/profile');
    } catch {
      showToast('提交订单失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFavorite = async (dish, e) => {
    e.stopPropagation();
    try {
      if (dish.is_favorite) {
        await api.removeFavorite(dish.id);
        showToast('已取消收藏');
      } else {
        await api.addFavorite(dish.id);
        showToast('已收藏');
      }
      setDishes(prev => prev.map(d =>
        d.id === dish.id ? { ...d, is_favorite: !d.is_favorite } : d
      ));
    } catch {
      showToast('操作失败', 'error');
    }
  };

  const getWarningTag = (dish) => {
    if (!dish.dietary_warnings || dish.dietary_warnings.length === 0) return null;
    const hasAllergy = dish.dietary_warnings.some(w => w.type === 'allergy');
    const hasDislike = dish.dietary_warnings.some(w => w.type === 'dislike');
    if (hasAllergy) {
      const names = dish.dietary_warnings.filter(w => w.type === 'allergy').map(w => w.ingredient).join('、');
      return { type: 'allergy', label: `忌口: ${names}`, className: 'dietary-tag-allergy' };
    }
    if (hasDislike) {
      const names = dish.dietary_warnings.filter(w => w.type === 'dislike').map(w => w.ingredient).join('、');
      return { type: 'dislike', label: `不爱吃: ${names}`, className: 'dietary-tag-dislike' };
    }
    return null;
  };

  const filteredCuisines = selectedRegion
    ? cuisines.filter(c => c.parent_id === selectedRegion)
    : cuisines;

  const handleClearFilters = () => {
    setSelectedRegion(null);
    setSelectedCuisine(null);
    setSelectedFilters({});
    // favoritesOnly and sortBy NOT reset (per UI-SPEC.md — 它们是 top-level 控件，不是 advanced filter)
  };

  // 共享分组切换逻辑：换分组必须清空标签/种类/菜系（不同分组标签体系不同，遗留选择会产生矛盾结果）。
  // 重新拉取由 buildParams(activeGroupId 依赖) → loadDishes → 既有 useEffect 自动触发，
  // 无需额外 effect（避免挂载/切换时双请求）。
  const applyGroupSelection = (groupId) => {
    setActiveGroupId(groupId);
    setSelectedFilters({});
    setSelectedRegion(null);
    setSelectedCuisine(null);
    setPage(1);
  };

  // 入口页选择分组（「我全都要」传 null）→ 进入分组菜单
  const handlePickGroup = (groupId) => {
    applyGroupSelection(groupId);
    setStage('browse');
  };

  // 返回入口页：清空分组与标签筛选，回到全量视角
  const handleBackToPick = () => {
    applyGroupSelection(null);
    setStage('pick');
  };

  const renderChefAvatars = (published, size = 24) => (
    <div style={{ display: 'flex', }}>
      {published.slice(0, 3).map(c => (
        <div key={c.id} style={{
          width: size, height: size, borderRadius: '50%',
          background: 'var(--md-color-primary)',
          color: 'var(--md-color-on-primary)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: size < 20 ? '0.55rem' : '0.65rem', fontWeight: 600,
          border: '2px solid var(--md-color-surface-container-lowest)',
          marginLeft: -6,
        }} title={c.display_name || c.username}>
          {(c.display_name || c.username).charAt(0).toUpperCase()}
        </div>
      ))}
      {published.length > 3 && (
        <div style={{
          width: size, height: size, borderRadius: '50%',
          background: 'var(--md-color-surface-container)',
          color: 'var(--md-color-on-surface-variant)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '0.55rem', fontWeight: 600,
          border: '2px solid var(--md-color-surface-container-lowest)',
          marginLeft: -6,
        }}>
          +{published.length - 3}
        </div>
      )}
    </div>
  );

  return (
    <div className="page-container">
      <Header title={isAdmin ? '点菜预览' : '点菜'} />

      {stage === 'browse' && (
        /* 浏览态顶部：当前分组名 + 页内返回入口控件 */
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--md-spacing-2)', padding: '0 var(--md-spacing-4) var(--md-spacing-1)' }}>
          <IconButton icon="arrow-back" ariaLabel="返回入口页" onClick={handleBackToPick} />
          <span style={{ fontSize: '0.95rem', fontWeight: 600 }}>{currentGroupName}</span>
        </div>
      )}

      {stage === 'pick' ? (
        /* 入口页：我饿了/我馋了/我渴了 三个方形按钮横排 + 我全都要 通栏按钮（购物车底栏保留） */
        <section className="section" style={{ paddingBottom: cartCount > 0 ? 140 : 80 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--md-spacing-2)' }}>
            {ENTRY_GROUPS.map(entry => {
              const group = groups.find(g => g.name === entry.name);
              if (!group) return null;
              return (
                <Card
                  key={entry.name}
                  variant="elevated"
                  onClick={() => handlePickGroup(group.id)}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--md-spacing-2)', padding: 'var(--md-spacing-5) var(--md-spacing-2)' }}
                >
                  <Icon name={entry.icon} size={36} />
                  <div style={{ fontSize: '0.95rem', fontWeight: 600, fontFamily: 'var(--md-font-display)' }}>{entry.label}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--md-color-on-surface-variant)' }}>{entry.name}</div>
                </Card>
              );
            })}
          </div>
          <Button
            variant="filled"
            style={{ width: '100%', marginTop: 'var(--md-spacing-4)' }}
            onClick={() => handlePickGroup(null)}
          >
            我全都要
          </Button>
        </section>
      ) : (
        <>
          <div className="search-bar">
        <span className="search-icon"><Icon name="search" size={20} /></span>
        <input
          type="text"
          placeholder="搜索菜名或食材..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div className="filter-action-row">
        <div className="filter-action-row__filters">
          <Button
            variant="tonal"
            size="sm"
            onClick={() => setShowFilters(true)}
            startIcon={<Icon name="filter" size={18} />}
          >
            高级筛选
          </Button>
          <Chip variant="filter" selected={favoritesOnly}
            onClick={() => setFavoritesOnly(!favoritesOnly)}
          >
            <Icon name="favorite" size={18} /> 收藏
          </Chip>
        </div>
        <div className="filter-action-row__actions">
          <select
            className="form-input"
            style={{ width: 'auto', appearance: 'none', paddingRight: 'var(--md-spacing-5)', background: `var(--md-color-surface-container) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%23999BAA'/%3E%3C/svg%3E") no-repeat right 8px center` }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="name">默认排序</option>
            <option value="created">最新添加</option>
            <option value="popular">热门优先</option>
          </select>
          <span style={{ fontSize: '0.75rem', color: 'var(--md-color-on-surface-variant)', lineHeight: '28px' }}>
            共 {total} 道
          </span>
        </div>
      </div>

      {showFilters && (
        <Sheet
          open
          onClose={() => setShowFilters(false)}
          title="高级筛选"
          footer={
            <div style={{ display: 'flex', gap: 'var(--md-spacing-2)', width: '100%' }}>
              <Button variant="tonal" className="flex-1" onClick={handleClearFilters}>清空</Button>
              <Button variant="filled" className="flex-1" onClick={() => setShowFilters(false)}>应用</Button>
            </div>
          }
        >
          <div className="filter-section">
            {/* 分组区块：全量/分组菜单下均可切换入口分组（与入口页进入效果一致）；「全部」或再次点击已选分组取消分组 */}
            <div className="filter-section-label">{getTypeMeta('group').label}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)', padding: '0 0 var(--md-spacing-1)'}}>
              <Chip variant="filter" selected={!activeGroupId}
                onClick={() => applyGroupSelection(null)}
              >
                全部
              </Chip>
              {groups.map(g => (
                <Chip variant="filter" selected={activeGroupId === g.id}
                  key={g.id}
                  onClick={() => applyGroupSelection(activeGroupId === g.id ? null : g.id)}
                >
                  {g.name}
                </Chip>
              ))}
            </div>
          </div>

          <div className="filter-section">
            <div className="filter-section-label">{getTypeMeta('region').label}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)', padding: '0 0 var(--md-spacing-1)'}}>
              <Chip variant="filter" selected={!selectedRegion}
                
                onClick={() => { setSelectedRegion(null); setSelectedCuisine(null); }}
              >
                全部
              </Chip>
              {regions.map(r => (
                <Chip variant="filter" selected={selectedRegion === r.id}
                  key={r.id}
                  
                  onClick={() => { setSelectedRegion(r.id); setSelectedCuisine(null); }}
                >
                  {r.name}
                </Chip>
              ))}
            </div>
          </div>

          {filteredCuisines.length > 0 && (
            <div className="filter-section">
              <div className="filter-section-label">{getTypeMeta('cuisine').label}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)', padding: '0 0 var(--md-spacing-1)'}}>
                <Chip variant="filter" selected={!selectedCuisine}
                  
                  onClick={() => setSelectedCuisine(null)}
                >
                  全部
                </Chip>
                {filteredCuisines.map(c => (
                  <Chip variant="filter" selected={selectedCuisine === c.id}
                    key={c.id}
                    
                    onClick={() => setSelectedCuisine(c.id)}
                  >
                    {c.name}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          {filterTypes.map(t => {
            const allItems = getByType(t.key);
            // 标签按当前分组隔离：全局标签（parent_id 为 null）或归属当前分组的标签才显示
            const items = activeGroupId
              ? allItems.filter(cat => !cat.parent_id || cat.parent_id === activeGroupId)
              : allItems;
            if (items.length === 0) return null;
            const meta = getTypeMeta(t.key);
            const selectedArr = selectedFilters[t.key] || [];
            return (
              <div className="filter-section" key={t.key}>
                <div className="filter-section-label">{meta.label}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)', padding: '0 0 var(--md-spacing-1)'}}>
                  {items.map(item => (
                    <Chip variant="filter" selected={selectedArr.includes(item.id)}
                      key={item.id}
                      
                      onClick={() => {
                        setSelectedFilters(prev => {
                          const arr = prev[t.key] || [];
                          return {
                            ...prev,
                            [t.key]: arr.includes(item.id) ? arr.filter(v => v !== item.id) : [...arr, item.id],
                          };
                        });
                      }}
                    >
                      {item.name}
                    </Chip>
                  ))}
                </div>
              </div>
            );
          })}
        </Sheet>
      )}

      {loading ? (
        <Loading />
      ) : dishes.length === 0 ? (
        <EmptyState icon="set-meal" text="没有找到菜品" />
      ) : (
        <section className="section pt-0" style={{ paddingBottom: cartCount > 0 ? 140 : 80 }}>
          <div className="dish-grid">
            {dishes.map((dish, index) => {
              const warning = getWarningTag(dish);
              const isLast = index === dishes.length - 1;
              const published = getPublishedChefs(dish);
              return (
                <div
                  key={dish.id}
                  ref={isLast ? lastDishRef : null}
                  style={{ minWidth: 0 }}
                >
                  <Card
                    variant="elevated"
                    onClick={() => navigate(`/dishes/${dish.id}`)}
                    image={
                      <>
                        {dish.image_url ? (
                          <img src={dish.image_url} alt={dish.name} onError={(e) => { e.target.style.display = 'none'; }} />
                        ) : (
                          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--md-color-surface-container)' }}><Icon name="set-meal" size={48} /></div>
                        )}
                        <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', flexDirection: 'column', gap: 'var(--md-spacing-1)'}}>
                          {dish.is_popular && <Badge tone="tertiary">推荐</Badge>}
                        </div>
                        {warning && (
                          <div className={`dietary-tag ${warning.className}`}>
                            {warning.label}
                          </div>
                        )}
                        {published.length > 0 && (
                          <div style={{ position: 'absolute', bottom: 8, right: 8 }}>
                            {renderChefAvatars(published)}
                          </div>
                        )}
                      </>
                    }
                    footer={
                      <>
                        <div style={{ display: 'flex', gap: 'var(--md-spacing-1)'}}>
                          <IconButton
                            icon={dish.is_favorite ? 'favorite' : 'favorite-border'}
                            ariaLabel={dish.is_favorite ? '取消收藏' : '收藏'}
                            onClick={(e) => handleToggleFavorite(dish, e)}
                            className="dish-fav-btn"
                            selected={dish.is_favorite}
                          />
                        </div>
                        {!isAdmin && (
                          <Button
                            variant="filled"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddToCart(dish);
                            }}
                          >
                            点菜
                          </Button>
                        )}
                      </>
                    }
                  >
                    <div style={{ fontSize: '0.95rem', fontWeight: 600, marginBottom: 'var(--md-spacing-1)', fontFamily: 'var(--md-font-display)' }}>{dish.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--md-color-on-surface-variant)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {dish.categories && dish.categories.map(c => c.name).join(' · ')}
                    </div>
                  </Card>
                </div>
              );
            })}
          </div>
          {loadingMore && (
            <div style={{ textAlign: 'center', padding: 'var(--md-spacing-4) 0', color: 'var(--md-color-on-surface-variant)', fontSize: '0.85rem' }}>
              <div className="loading-spinner" style={{ display: 'inline-block', marginRight: 'var(--md-spacing-2)', width: 16, height: 16, borderWidth: 2 }}></div>
              加载更多...
            </div>
          )}
          {!hasMore && dishes.length > 20 && (
            <div style={{ textAlign: 'center', padding: 'var(--md-spacing-4) 0', color: 'var(--md-color-on-surface-variant)', fontSize: '0.8rem' }}>
              没有更多菜品了
            </div>
          )}
        </section>
      )}
        </>
      )}

      {!isAdmin && (
        <div className="cart-bar">
          <div style={{ flex: 1, cursor: 'pointer' }} onClick={() => setCartExpanded(!cartExpanded)}>
            <span style={{ marginRight: 'var(--md-spacing-1)'}}><Icon name="shopping-cart" size={22} /></span>
            <span style={{ fontWeight: 600 }}>已点 {cartCount} 道菜</span>
            <span style={{ marginLeft: 'var(--md-spacing-2)', fontSize: '0.8rem', color: 'var(--md-color-on-surface-variant)' }}>
              {cartExpanded ? '收起 ▲' : '展开 ▼'}
            </span>
          </div>
          <Button
            variant="filled"
            size="sm"
            loading={submitting}
            onClick={handleConfirmOrder}
            disabled={cartCount === 0}
          >
            确认点菜
          </Button>
        </div>
      )}

      {!isAdmin && cartExpanded && (
        <div className="cart-detail-panel">
          {cart.map(item => (
            <div key={item.cart_key} className="cart-detail-item">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.85rem' }}>{item.dish_name}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--md-color-on-surface-variant)', marginTop: 'var(--md-spacing-1)' }}>
                  <Icon name="chef" size={16} /> {item.chef_name}
                </div>
              </div>
              <div className="qty-stepper">
                <button onClick={() => updateQuantity(item.cart_key, -1)}>−</button>
                <span className="qty-value">{item.quantity}</span>
                <button onClick={() => updateQuantity(item.cart_key, 1)}>+</button>
              </div>
              <IconButton
                icon="close"
                ariaLabel="移除"
                onClick={() => removeFromCart(item.cart_key)}
                style={{ color: 'var(--md-color-error)' }}
              />
            </div>
          ))}
        </div>
      )}

      {showChefPicker && chefPickerDish && (
        <Modal
          open
          onClose={() => setShowChefPicker(false)}
          title="选择厨师"
          style={{ maxWidth: 360 }}
        >
          <div style={{ fontSize: '0.85rem', color: 'var(--md-color-on-surface-variant)', marginBottom: 'var(--md-spacing-3)'}}>
            「{chefPickerDish.name}」有多位厨师可做，请选择：
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--md-spacing-2)'}}>
            {chefPickerChefs.map(chef => (
              <Card
                key={chef.id}
                variant="filled"
                onClick={() => {
                  addDishToCart(chefPickerDish, chef);
                  setShowChefPicker(false);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--md-spacing-3)', textAlign: 'left' }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: '50%',
                    background: 'var(--md-color-primary)', color: 'var(--md-color-on-primary)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '0.9rem', fontWeight: 600, flexShrink: 0,
                  }}>
                    {(chef.display_name || chef.username).charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{chef.display_name || chef.username}</div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </Modal>
      )}

      {showConfirmModal && (
        <Modal
          open
          onClose={() => setShowConfirmModal(false)}
          title="确认订单"
          actions={[
            <Button key="cancel" variant="tonal" onClick={() => setShowConfirmModal(false)}>取消</Button>,
            <Button key="submit" variant="filled" onClick={handleSubmitOrder} loading={submitting}>
              确认提交
            </Button>,
          ]}
        >
          {/* SC-10: select 保留 .form-input */}
          <div style={{ marginBottom: 'var(--md-spacing-4)'}}>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 500, color: 'var(--md-color-on-surface-variant)', marginBottom: 'var(--md-spacing-1)'}}>用餐时间</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-1)', marginBottom: 'var(--md-spacing-2)'}}>
              {(() => {
                const today = new Date();
                const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                const weekday = (d) => ['周日','周一','周二','周三','周四','周五','周六'][d.getDay()];
                const dates = Array.from({ length: 7 }, (_, i) => {
                  const d = new Date(today);
                  d.setDate(d.getDate() + i);
                  return { value: fmt(d), label: i === 0 ? '今天' : i === 1 ? '明天' : i === 2 ? '后天' : `${d.getMonth()+1}/${d.getDate()}`, sub: i === 0 ? '' : weekday(d) };
                });
                return dates.map(d => (
                  <Chip variant="filter" selected={mealDate === d.value}
                    key={d.value}
                    onClick={() => { setMealDate(d.value); if (mealType === 'now') setMealType(''); }}
                  >
                    <span>{d.label}</span>
                    {d.sub && <span style={{ fontSize: '0.65rem', opacity: 0.7 }}>{d.sub}</span>}
                  </Chip>
                ));
              })()}
            </div>
            <select
              className="form-input"
              value={mealType}
              onChange={(e) => setMealType(e.target.value)}
            >
              <option value="breakfast">早餐</option>
              <option value="lunch">午餐</option>
              <option value="dinner">晚餐</option>
              {(() => { const t = new Date(); return mealDate === `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; })() && <option value="now">现在就想吃</option>}
            </select>
          </div>
          <div style={{ marginTop: 'var(--md-spacing-4)', padding: 'var(--md-spacing-3)', background: 'var(--md-color-surface-container)', borderRadius: 'var(--md-radius-sm)' }}>
            <div style={{ fontSize: '0.8rem', color: 'var(--md-color-on-surface-variant)', marginBottom: 'var(--md-spacing-2)'}}>
              确认订单 ({cartCount} 道菜)
            </div>
            {cart.map(item => (
              <div key={item.cart_key} style={{ fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between', padding: 'var(--md-spacing-1) 0'}}>
                <span>
                  {item.dish_name}
                  <span style={{ color: 'var(--md-color-on-surface-variant)', marginLeft: 'var(--md-spacing-1)'}}>· {item.chef_name}</span>
                </span>
                <span>×{item.quantity}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}

      <BottomBar />
    </div>
  );
}
