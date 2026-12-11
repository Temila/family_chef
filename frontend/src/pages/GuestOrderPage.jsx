import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { useToast } from '../contexts/ToastContext';
import Loading from '../components/Loading';
import EmptyState from '../components/EmptyState';
import GuestDishCard from '../components/GuestDishCard';
import Button from '../components/primitives/Button';
import IconButton from '../components/primitives/IconButton';
import Icon from '../components/primitives/Icon';
import Chip from '../components/primitives/Chip';

async function guestFetch(url, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const res = await fetch(`/api/guest${url}`, { ...options, headers });
  const text = await res.text();
  if (!text) {
    if (!res.ok) throw new Error(`请求失败 (${res.status})`);
    return null;
  }
  const data = JSON.parse(text);
  if (!res.ok) throw new Error(data.detail || '请求失败');
  return data;
}

// 访客点菜入口页静态配置：意图文案 → 分组分类名（与登录用户 OrderPage 保持一致）
const ENTRY_GROUPS = [
  { name: '主食', label: '我饿了', icon: 'ramen-dining' },
  { name: '零食', label: '我馋了', icon: 'cookie' },
  { name: '饮品', label: '我渴了', icon: 'local-cafe' },
];

export default function GuestOrderPage() {
  const { token } = useParams();
  const { showToast } = useToast();

  const [pageState, setPageState] = useState('loading');
  const [dishes, setDishes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [cart, setCart] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [orderNo, setOrderNo] = useState('');
  const [orderSummary, setOrderSummary] = useState(null);
  const [chefName, setChefName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [selectedCuisine, setSelectedCuisine] = useState(null);
  const [selectedFilters, setSelectedFilters] = useState({});
  const [showFilters, setShowFilters] = useState(false);
  const [cartExpanded, setCartExpanded] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // 入口页状态机：'pick' 选分组入口 → 'browse' 分组菜单（纯前端过滤）
  const [stage, setStage] = useState('pick');
  const [activeGroupId, setActiveGroupId] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const catRes = await fetch('/api/categories?page=1&page_size=100');
        const catText = await catRes.text();
        if (catText) {
          const catData = JSON.parse(catText);
          setCategories(catData.items || []);
        }
      } catch { /* categories optional */ }

      try {
        const res = await guestFetch(`/${token}/dishes?page=1&page_size=100`);
        setDishes(res.items || []);
        const firstDish = (res.items || [])[0];
        if (firstDish && firstDish.chefs) {
          const pub = firstDish.chefs.find(c => c.publish_status === 'published');
          if (pub) setChefName(pub.display_name || pub.username);
        }
        setPageState('browsing');
      } catch (err) {
        if (err.message.includes('已被使用')) {
          try {
            const summary = await guestFetch(`/${token}/summary`);
            setOrderSummary(summary);
            setPageState('used');
          } catch {
            setErrorMsg('获取订单摘要失败');
            setPageState('error');
          }
        } else {
          setErrorMsg(err.message);
          setPageState('error');
        }
      }
    })();
  }, [token]);

  const addToCart = useCallback((dish) => {
    setCart(prev => {
      const existing = prev.find(item => item.dish_id === dish.id);
      if (existing) {
        return prev.map(item =>
          item.dish_id === dish.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { dish_id: dish.id, dish_name: dish.name, quantity: 1 }];
    });
  }, []);

  const removeFromCart = useCallback((dishId) => {
    setCart(prev => {
      const existing = prev.find(item => item.dish_id === dishId);
      if (!existing) return prev;
      if (existing.quantity > 1) {
        return prev.map(item =>
          item.dish_id === dishId ? { ...item, quantity: item.quantity - 1 } : item
        );
      }
      return prev.filter(item => item.dish_id !== dishId);
    });
  }, []);

  const getQuantity = useCallback((dishId) => {
    return cart.find(item => item.dish_id === dishId)?.quantity || 0;
  }, [cart]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const categoryTypes = {};
  for (const cat of categories) {
    const type = cat.type || 'other';
    if (!categoryTypes[type]) categoryTypes[type] = [];
    categoryTypes[type].push(cat);
  }

  const regions = categoryTypes.region || [];
  const cuisines = categoryTypes.cuisine || [];
  const filteredCuisines = selectedRegion
    ? cuisines.filter(c => c.parent_id === selectedRegion)
    : cuisines;
  // group 为入口页专用分组维度，不进高级筛选面板
  const filterTypes = Object.keys(categoryTypes).filter(t => !['region', 'cuisine', 'ingredient', 'group'].includes(t));

  const typeLabels = { region: '种类', cuisine: '菜系', taste: '口味', season: '季节', ingredient: '食材', group: '分组', other: '其他' };

  const groups = categoryTypes.group || [];
  const currentGroupName = activeGroupId
    ? (groups.find(g => g.id === activeGroupId)?.name ?? '全部菜品')
    : '全部菜品';

  // 共享分组切换逻辑：换分组必须清空标签/种类/菜系（不同分组标签体系不同，遗留选择会产生矛盾结果）。
  // 纯前端状态，无重新请求（客户端过滤由 filteredDishes 的 activeGroupId 分支完成）。
  const applyGroupSelection = (groupId) => {
    setActiveGroupId(groupId);
    setSelectedFilters({});
    setSelectedRegion(null);
    setSelectedCuisine(null);
  };

  // 入口页选择分组（「我全都要」传 null）→ 进入分组菜单
  const handlePickGroup = (groupId) => {
    applyGroupSelection(groupId);
    setStage('browse');
  };

  // 返回入口页：清空分组与标签筛选
  const handleBackToPick = () => {
    applyGroupSelection(null);
    setStage('pick');
  };

  const filteredDishes = dishes.filter(dish => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const nameMatch = dish.name && dish.name.toLowerCase().includes(q);
      const pinyinMatch = dish.pinyin && dish.pinyin.toLowerCase().includes(q);
      if (!nameMatch && !pinyinMatch) return false;
    }
    const dishCatIds = (dish.categories || []).map(c => c.id);
    // 分组过滤：未归属当前分组的菜品只在「我全都要」全量菜单中出现
    if (activeGroupId && !dishCatIds.includes(activeGroupId)) return false;
    if (selectedRegion && !dishCatIds.includes(selectedRegion)) return false;
    if (selectedCuisine && !dishCatIds.includes(selectedCuisine)) return false;
    for (const t of filterTypes) {
      const ids = selectedFilters[t] || [];
      if (ids.length > 0 && !ids.some(id => dishCatIds.includes(id))) return false;
    }
    return true;
  });

  const handleSubmitOrder = async () => {
    if (cart.length === 0) {
      showToast('购物车为空', 'error');
      return;
    }
    try {
      setSubmitting(true);
      const result = await guestFetch(`/${token}/orders`, {
        method: 'POST',
        body: JSON.stringify({
          items: cart.map(item => ({ dish_id: item.dish_id, quantity: item.quantity })),
        }),
      });
      setOrderNo(result.order_no);
      setPageState('confirmed');
    } catch (err) {
      showToast(err.message || '提交订单失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (pageState === 'loading') {
    return (
      <div className="guest-page">
        <Loading message="正在加载菜品..." />
      </div>
    );
  }

  if (pageState === 'error') {
    return (
      <div className="guest-page">
        <div className="guest-error">
          <div className="guest-error-icon"><Icon name="mood-bad" size={48} /></div>
          <div className="guest-error-title">{errorMsg}</div>
          <div className="guest-error-desc">请联系邀请人获取新的链接</div>
        </div>
      </div>
    );
  }

  if (pageState === 'used') {
    return (
      <div className="guest-page">
        <div className="guest-confirm">
          <div className="guest-confirm-icon"><Icon name="inventory-2" size={48} /></div>
          <div className="guest-confirm-title">已提交的订单</div>
          {orderSummary && orderSummary.order_no && (
            <div className="guest-confirm-order-no">订单号: {orderSummary.order_no}</div>
          )}
          {orderSummary && orderSummary.items && orderSummary.items.length > 0 && (
            <div className="guest-confirm-list">
              {orderSummary.items.map((item, idx) => (
                <div key={idx} className="guest-confirm-item">
                  <span>{item.dish_name}</span>
                  <span>×{item.quantity}</span>
                </div>
              ))}
            </div>
          )}
          <div className="guest-confirm-footer">订单已提交，请耐心等待</div>
        </div>
      </div>
    );
  }

  if (pageState === 'confirmed') {
    return (
      <div className="guest-page">
        <div className="guest-confirm">
          <div className="guest-confirm-icon"><Icon name="check" size={48} /></div>
          <div className="guest-confirm-title">点单成功</div>
          <div className="guest-confirm-subtitle">已通知厨师，请耐心等待</div>
          <div className="guest-confirm-order-no">订单号: {orderNo}</div>
          <div className="guest-confirm-list">
            {cart.map(item => (
              <div key={item.dish_id} className="guest-confirm-item">
                <span>{item.dish_name}</span>
                <span>×{item.quantity}</span>
              </div>
            ))}
          </div>
          {chefName && (
            <div style={{ fontSize: '0.85rem', color: 'var(--md-color-on-surface-variant)', marginBottom: 'var(--md-spacing-4)'}}>
              <Icon name="chef" size={20} /> {chefName}
            </div>
          )}
          <div className="guest-confirm-footer">关闭本页即可</div>
        </div>
      </div>
    );
  }

  return (
    <div className="guest-page">
      {stage === 'browse' && (
        /* 浏览态顶部：当前分组名 + 页内返回入口控件 */
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--md-spacing-2)', padding: '0 var(--md-spacing-4) var(--md-spacing-1)' }}>
          <IconButton icon="arrow-back" ariaLabel="返回入口页" onClick={handleBackToPick} />
          <span style={{ fontSize: '0.95rem', fontWeight: 600 }}>{currentGroupName}</span>
        </div>
      )}

      {stage === 'pick' ? (
        /* 入口页：我饿了/我馋了/我渴了 三个方形按钮横排 + 我全都要 通栏按钮（购物车底栏保留） */
        <div style={{ padding: 'var(--md-spacing-4)', paddingBottom: cartCount > 0 ? 140 : 80 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--md-spacing-2)' }}>
            {ENTRY_GROUPS.map(entry => {
              const group = groups.find(g => g.name === entry.name);
              if (!group) return null;
              return (
                <button
                  key={entry.name}
                  type="button"
                  onClick={() => handlePickGroup(group.id)}
                  style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    gap: 'var(--md-spacing-2)', padding: 'var(--md-spacing-5) var(--md-spacing-2)',
                    background: 'var(--md-color-surface-container-lowest)',
                    border: '1px solid var(--md-color-outline-variant)',
                    borderRadius: 'var(--md-radius-md)',
                    cursor: 'pointer', color: 'var(--md-color-on-surface)',
                  }}
                >
                  <Icon name={entry.icon} size={36} />
                  <span style={{ fontSize: '0.95rem', fontWeight: 600, fontFamily: 'var(--md-font-display)' }}>{entry.label}</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--md-color-on-surface-variant)' }}>{entry.name}</span>
                </button>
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
        </div>
      ) : (
        <>
      <div className="search-bar">
        <span className="search-icon"><Icon name="search" size={20} /></span>
        <input
          type="text"
          placeholder="搜索菜品..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)', padding: '0 var(--md-spacing-4) var(--md-spacing-1)'}}>
        <Chip variant="filter"
          
          onClick={() => setShowFilters(!showFilters)}
          style={{ fontSize: '0.75rem' }}
        >
          {showFilters ? '收起筛选 ▲' : '展开筛选 ▼'}
        </Chip>
        <span style={{ fontSize: '0.75rem', color: 'var(--md-color-on-surface-variant)', lineHeight: '28px' }}>
          共 {filteredDishes.length} 道
        </span>
      </div>

      {showFilters && (
        <div style={{ padding: '0 var(--md-spacing-4) var(--md-spacing-3)', borderBottom: '1px solid var(--md-color-outline-variant)' }}>
          {groups.length > 0 && (
            <div className="filter-section">
              {/* 分组区块：全量/分组菜单下均可切换入口分组（与入口页进入效果一致）；「全部」或再次点击已选分组取消分组 */}
              <div className="filter-section-label">{typeLabels.group}</div>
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
          )}

          {regions.length > 0 && (
            <div className="filter-section">
              <div className="filter-section-label">{typeLabels.region}</div>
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
          )}

          {filteredCuisines.length > 0 && (
            <div className="filter-section">
              <div className="filter-section-label">{typeLabels.cuisine}</div>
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
            const allItems = categoryTypes[t] || [];
            // 标签按当前分组隔离：全局标签（parent_id 为 null）或归属当前分组的标签才显示
            const items = activeGroupId
              ? allItems.filter(cat => !cat.parent_id || cat.parent_id === activeGroupId)
              : allItems;
            if (items.length === 0) return null;
            const selectedArr = selectedFilters[t] || [];
            return (
              <div className="filter-section" key={t}>
                <div className="filter-section-label">{typeLabels[t] || t}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)', padding: '0 0 var(--md-spacing-1)'}}>
                  {items.map(item => (
                    <Chip variant="filter" selected={selectedArr.includes(item.id)}
                      key={item.id}
                      
                      onClick={() => {
                        setSelectedFilters(prev => {
                          const arr = prev[t] || [];
                          return {
                            ...prev,
                            [t]: arr.includes(item.id) ? arr.filter(v => v !== item.id) : [...arr, item.id],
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
        </div>
      )}

      {filteredDishes.length === 0 ? (
        <EmptyState icon="set-meal" text="没有找到菜品" subtext="请尝试其他筛选条件" />
      ) : (
        <div className="dish-grid" style={{ paddingBottom: cartCount > 0 ? 140 : 80 }}>
          {filteredDishes.map(dish => (
            <GuestDishCard
              key={dish.id}
              dish={dish}
              quantity={getQuantity(dish.id)}
              onAdd={addToCart}
              onRemove={removeFromCart}
            />
          ))}
        </div>
      )}
        </>
      )}

      <div className="cart-bar guest-cart-bar">
        <div style={{ flex: 1, cursor: 'pointer' }} onClick={() => setCartExpanded(!cartExpanded)}>
          <span style={{ marginRight: 'var(--md-spacing-1)'}}><Icon name="shopping-cart" size={22} /></span>
          <span style={{ fontWeight: 600 }}>已选 {cartCount} 道菜</span>
          <span style={{ marginLeft: 'var(--md-spacing-2)', fontSize: '0.8rem', color: 'var(--md-color-on-surface-variant)' }}>
            {cartExpanded ? '收起 ▲' : '展开 ▼'}
          </span>
        </div>
        <Button
          variant="filled"
          size="sm"
          loading={submitting}
          onClick={handleSubmitOrder}
          disabled={cartCount === 0}
        >
          提交订单
        </Button>
      </div>

      {cartExpanded && (
        <>
          <div
            style={{
              position: 'fixed', inset: 0, background: 'var(--md-color-scrim)',
              zIndex: 148,
            }}
            onClick={() => setCartExpanded(false)}
          />
          <div className="cart-detail-panel">
            {cart.map(item => (
              <div key={item.dish_id} className="cart-detail-item">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.85rem' }}>{item.dish_name}</div>
                </div>
                <div className="qty-stepper">
                  <button onClick={() => removeFromCart(item.dish_id)}>−</button>
                  <span className="qty-value">{item.quantity}</span>
                  <button onClick={() => {
                    const dish = dishes.find(d => d.id === item.dish_id);
                    if (dish) addToCart(dish);
                  }}>+</button>
                </div>
                <IconButton
                  icon="close"
                  ariaLabel="移除"
                  onClick={() => setCart(prev => prev.filter(c => c.dish_id !== item.dish_id))}
                  style={{ color: 'var(--md-color-error)' }}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
