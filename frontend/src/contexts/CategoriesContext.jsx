import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../api/client';

/* eslint-disable react-refresh/only-export-components -- Context Provider 与 useCategories 同文件导出是 React Context 标准范式；拆分 Hook 需改动所有消费方导入（架构变更，超出 lint 清理范围） */

const CategoriesContext = createContext(null);

const TYPE_META = {
  region: { label: '种类', icon: '📂' },
  cuisine: { label: '菜系', icon: '🍜' },
  taste: { label: '口味', icon: '👅' },
  season: { label: '季节', icon: '🌤️' },
  ingredient: { label: '食材分类', icon: '🥬' },
  group: { label: '分组', icon: '🍽️' },
  dimension: { label: '维度', icon: '🗂️' },
};

export const CategoriesProvider = ({ children }) => {
  const [allCategories, setAllCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadCategories = useCallback(async () => {
    try {
      const res = await api.getCategories();
      setAllCategories(res.items || []);
    } catch (err) {
      console.error('Failed to load categories:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // queueMicrotask 规避 set-state-in-effect
    queueMicrotask(() => { loadCategories(); });
  }, [loadCategories]);

  const getByType = useCallback((type) => {
    return allCategories.filter(c => c.type === type);
  }, [allCategories]);

  const getTypeMeta = useCallback((type) => {
    return TYPE_META[type] || { label: type, icon: '📂' };
  }, []);

  const categoryTypes = useCallback(() => {
    const seen = new Map();
    for (const c of allCategories) {
      if (!seen.has(c.type)) {
        seen.set(c.type, TYPE_META[c.type] || { label: c.type, icon: '📂' });
      }
    }
    return Array.from(seen.entries()).map(([key, meta]) => ({ key, ...meta }));
  }, [allCategories]);

  // 三级树 helper：返回某 L1 分组下的 [{ dimension, children }] 结构
  // （dimension = 该组的 L2 维度节点；children = 维度下的 L3 标签，按 parent_id 归组）
  const getGroupTree = useCallback((groupId) => {
    const dimensions = allCategories.filter(c => c.type === 'dimension' && c.parent_id === groupId);
    return dimensions.map(dimension => ({
      dimension,
      children: allCategories.filter(c => c.parent_id === dimension.id),
    }));
  }, [allCategories]);

  const value = {
    allCategories,
    loading,
    getByType,
    getTypeMeta,
    categoryTypes,
    getGroupTree,
    reload: loadCategories,
  };

  return (
    <CategoriesContext.Provider value={value}>
      {children}
    </CategoriesContext.Provider>
  );
};

export const useCategories = () => {
  const context = useContext(CategoriesContext);
  if (!context) {
    throw new Error('useCategories must be used within a CategoriesProvider');
  }
  return context;
};

export default CategoriesContext;
