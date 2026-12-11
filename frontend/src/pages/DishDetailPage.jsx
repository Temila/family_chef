import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import api from '../api/client';
import Header from '../components/Header';
import BottomBar from '../components/BottomBar';
import Badge from '../components/primitives/Badge';
import Loading from '../components/Loading';
import Button from '../components/primitives/Button';
import IconButton from '../components/primitives/IconButton';
import Icon from '../components/primitives/Icon';

export default function DishDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();

  // Phase 12 D-EMOJI-01: 食材分类 emoji → Icon 名称（经 <Icon name> 渲染）
  const ING_CATEGORY_ICONS = {
    '肉类': 'set-meal',
    '蔬菜': 'eco',
    '海鲜': 'set-meal',
    '水果': 'eco',
    '调味品': 'spa',
    '辅料': 'spa',
    '其他': 'inventory-2',
  };

  const [dish, setDish] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState(1);

  const loadDish = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getDish(id);
      setDish(res);
    } catch {
      showToast('加载菜品详情失败', 'error');
      navigate('/home');
    } finally {
      setLoading(false);
    }
  }, [id, showToast, navigate]);

  useEffect(() => {
    // queueMicrotask 规避 set-state-in-effect
    queueMicrotask(() => { loadDish(); });
  }, [loadDish]);

  const getCart = () => {
    const saved = localStorage.getItem('fc_cart');
    return saved ? JSON.parse(saved) : [];
  };

  const saveCart = (newCart) => {
    localStorage.setItem('fc_cart', JSON.stringify(newCart));
  };

  const handleAddToCart = () => {
    if (!user) {
      showToast('请先登录', 'error');
      navigate('/login');
      return;
    }
    const cart = getCart();
    const existing = cart.find(item => item.dish_id === dish.id);
    if (existing) {
      existing.quantity += quantity;
    } else {
      cart.push({
        dish_id: dish.id,
        dish_name: dish.name,
        quantity,
      });
    }
    saveCart(cart);
    showToast(`已添加 ${quantity} 份 ${dish.name}`);
    setQuantity(1);
  };

  const handleFavorite = async () => {
    if (!user) {
      showToast('请先登录', 'error');
      navigate('/login');
      return;
    }
    try {
      if (dish.is_favorite) {
        await api.removeFavorite(dish.id);
        setDish({ ...dish, is_favorite: false });
        showToast('已取消收藏');
      } else {
        await api.addFavorite(dish.id);
        setDish({ ...dish, is_favorite: true });
        showToast('已收藏');
      }
    } catch {
      showToast('操作失败', 'error');
    }
  };

  if (loading) {
    return (
      <div className="page-container">
        <Header title="菜品详情" showBack />
        <Loading />
      </div>
    );
  }

  if (!dish) return null;

  // 三级树分类展示：(a) 分组归属（type=group 单独一行）；(b) 维度分区（L3 按 parent_name 归组，空值兜底「其他」）
  const groupCats = (dish.categories || []).filter(c => c.type === 'group');
  const dimensionGroupsMap = {};
  for (const c of dish.categories || []) {
    if (['region', 'cuisine', 'taste', 'season'].includes(c.type)) {
      const key = c.parent_name || '其他';
      (dimensionGroupsMap[key] = dimensionGroupsMap[key] || []).push(c.name);
    }
  }
  const dimensionGroups = Object.entries(dimensionGroupsMap);

  return (
    <div className="page-container">
      <Header
        title={dish.name}
        showBack
        actions={
          <div className="header-action-bar" style={{ display: 'flex', gap: 'var(--md-spacing-2)'}}>
            <IconButton
              icon={dish.is_favorite ? 'favorite' : 'favorite-border'}
              ariaLabel={dish.is_favorite ? '取消收藏' : '收藏'}
              onClick={handleFavorite}
              selected={dish.is_favorite}
            />
          </div>
        }
      />

      {dish.image_url && (
        <div className="hero-image">
          <img src={dish.image_url} alt={dish.name} />
        </div>
      )}

      <section className="section">
        <div className="flex items-center gap-3 mb-4">
          <h2 style={{ fontFamily: 'var(--md-font-display)', fontSize: '1.3rem', fontWeight: 700, color: 'var(--md-color-on-surface)' }}>
            {dish.name}
          </h2>
          {dish.is_popular && <Badge status="published" text="推荐" type="gold" />}
          {dish.is_semifinished && (
            <span style={{ fontSize: '0.75rem', padding: '2px var(--md-spacing-2)', borderRadius: 'var(--md-radius-xs)', background: 'var(--md-color-tertiary-container)', color: 'var(--md-color-on-tertiary-container)', fontWeight: 600 }}>半成品</span>
          )}
        </div>

        {dish.description && (
          <p style={{ color: 'var(--md-color-on-surface-variant)', lineHeight: 1.6, marginBottom: 'var(--md-spacing-4)', fontSize: '0.9rem' }}>
            {dish.description}
          </p>
        )}

        {dish.dietary_warning && (
          <div
            className={`dietary-warning-card ${dish.dietary_warning.type === 'allergy' ? 'allergy' : 'dislike'}`}
          >
            <span><Icon name="warning" size={20} /></span>
            <span>
              {dish.dietary_warning.type === 'allergy' ? '严格忌口' : '不爱吃'}: {dish.dietary_warning.ingredient}
            </span>
          </div>
        )}

        <div className="info-pills" style={{ marginBottom: 'var(--md-spacing-4)'}}>
          {/* 分组归属行（三级树 L1） */}
          {groupCats.length > 0 && (
            <span className="info-pill">🍽️ {groupCats.map(c => c.name).join('、')}</span>
          )}
          {/* 维度分区行：按 parent_name 分组展示（依赖后端 CategoryInfo.parent_name 预加载） */}
          {dimensionGroups.map(([dimName, items]) => (
            <span className="info-pill" key={dimName}>{dimName}：{items.join('、')}</span>
          ))}
        </div>

        {dish.ingredients && dish.ingredients.length > 0 && (
          <div style={{ marginTop: 'var(--md-spacing-5)'}}>
            <h3 className="section-title"><Icon name="set-meal" size={20} /> 食材列表</h3>
            {Object.entries(
              dish.ingredients.reduce((acc, ing) => {
                const cat = ing.category || '其他';
                (acc[cat] = acc[cat] || []).push(ing);
                return acc;
              }, {})
            ).map(([cat, items]) => (
              <div key={cat} style={{ marginBottom: 'var(--md-spacing-4)'}}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--md-spacing-1)', marginBottom: 'var(--md-spacing-2)'}}>
                  <span style={{ fontSize: '1rem' }}><Icon name={ING_CATEGORY_ICONS[cat] || 'inventory-2'} size={20} /></span>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--md-color-on-surface-variant)' }}>{cat}</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)'}}>
                  {items.map(ing => (
                    <span key={ing.id} className="ingredient-tag">
                      {ing.name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {dish.semifinished_ingredients && dish.semifinished_ingredients.length > 0 && (
          <div style={{ marginTop: 'var(--md-spacing-5)'}}>
            <h3 className="section-title"><Icon name="ramen-dining" size={20} /> 半成品食材</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--md-spacing-2)'}}>
              {dish.semifinished_ingredients.map(sf => (
                <span key={sf.id} className="ingredient-tag" style={{ background: 'var(--md-color-tertiary-container)', color: 'var(--md-color-on-tertiary-container)' }}>
                  {sf.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {dish.status === 'published' && !dish.is_semifinished && (
        <div className="cart-bar">
          <div className="qty-stepper">
            <button onClick={() => setQuantity(Math.max(1, quantity - 1))}>−</button>
            <span className="qty-value">{quantity}</span>
            <button onClick={() => setQuantity(quantity + 1)}>+</button>
          </div>
          <Button
            variant="filled"
            onClick={handleAddToCart}
          >
            加入已点菜品 · {quantity}份
          </Button>
        </div>
      )}

      <BottomBar />
    </div>
  );
}
