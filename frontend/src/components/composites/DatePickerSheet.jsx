/**
 * DatePickerSheet Composite — 移动端友好的日期选择弹层（自绘日历）
 *
 * 为什么不用原生 <input type="date">：iOS 16+ 的内联日历 popover 在 Modal 内会被
 * 裁剪/错位，老 WebView 对透明覆盖层的兼容性也不稳定。自绘日历 + Sheet 响应式弹层
 * （移动端底部 sheet / 桌面居中 modal）行为完全可控，格子触控目标 44px。
 *
 * 公开 API：
 *   open      控制渲染
 *   onClose   关闭回调
 *   value     当前选中日期（YYYY-MM-DD），可为空
 *   min       最小可选日期（YYYY-MM-DD），早于该日期的格子禁用
 *   onChange  选中日期回调（YYYY-MM-DD）；点击格子即生效并关闭弹层
 */

import { useState, useEffect } from 'react';
import Sheet from './Sheet';
import IconButton from '../primitives/IconButton';
import Button from '../primitives/Button';

// 本地日期 → YYYY-MM-DD（字符串拼接，避免 toISOString 的 UTC 时区偏移）
const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// 周表头：周一起始（中文语境习惯）
const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

export default function DatePickerSheet({ open, onClose, value, min, onChange }) {
  // 视图年月：打开弹层时同步到已选日期（或今天）所在月份
  const [view, setView] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  useEffect(() => {
    if (!open) return;
    // queueMicrotask 规避 set-state-in-effect
    queueMicrotask(() => {
      const base = value ? new Date(`${value}T00:00:00`) : new Date();
      setView({ y: base.getFullYear(), m: base.getMonth() });
    });
  }, [open, value]);

  const minDate = min ? new Date(`${min}T00:00:00`) : null;

  const handleSelect = (dateStr) => {
    onChange(dateStr);
    onClose();
  };

  const shiftMonth = (delta) => {
    setView(v => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  };

  // 当前视图月份已到达 min 所在月份 → 禁用「上个月」
  const atMinMonth = Boolean(minDate) && new Date(view.y, view.m, 1) <= new Date(minDate.getFullYear(), minDate.getMonth(), 1);

  // 日历网格：周一起始的前导空白 + 当月日期序号
  const firstWeekdayOffset = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const cells = [
    ...Array(firstWeekdayOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const todayStr = fmt(new Date());
  const cellDate = (d) => `${view.y}-${String(view.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const cellStyle = (d) => {
    const dateStr = cellDate(d);
    const disabled = Boolean(min) && dateStr < min;
    const selected = value === dateStr;
    const isToday = dateStr === todayStr;
    return {
      key: d,
      type: 'button',
      disabled,
      onClick: () => handleSelect(dateStr),
      style: {
        height: 44,
        border: 'none',
        borderRadius: '50%',
        fontSize: '0.9rem',
        fontFamily: 'inherit',
        cursor: disabled ? 'default' : 'pointer',
        ...(selected
          ? { background: 'var(--md-color-primary)', color: 'var(--md-color-on-primary)', fontWeight: 600 }
          : disabled
            ? { background: 'transparent', color: 'var(--md-color-on-surface-variant)', opacity: 0.35 }
            : { background: 'var(--md-color-surface-container-high)', color: 'var(--md-color-on-surface)' }),
        ...(isToday && !selected ? { boxShadow: 'inset 0 0 0 1.5px var(--md-color-primary)' } : {}),
      },
    };
  };

  return (
    <Sheet open={open} onClose={onClose} title="选择用餐日期">
      {/* 月份切换头部 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--md-spacing-2)' }}>
        <IconButton icon="arrow-back" ariaLabel="上个月" disabled={atMinMonth} onClick={() => shiftMonth(-1)} />
        <span style={{ fontSize: '1rem', fontWeight: 600 }}>{view.y}年{view.m + 1}月</span>
        <IconButton icon="arrow-forward" ariaLabel="下个月" onClick={() => shiftMonth(1)} />
      </div>

      {/* 星期表头 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center', marginBottom: 'var(--md-spacing-1)' }}>
        {WEEKDAY_HEADERS.map(w => (
          <div key={w} style={{ fontSize: '0.75rem', color: 'var(--md-color-on-surface-variant)', padding: 'var(--md-spacing-1) 0' }}>
            {w}
          </div>
        ))}
      </div>

      {/* 日期网格：点击格子即选中并关闭 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', rowGap: 'var(--md-spacing-1)' }}>
        {cells.map((d, i) => (d === null
          ? <div key={`pad-${i}`} />
          : <button {...cellStyle(d)}>{d}</button>
        ))}
      </div>

      {/* 底部操作：回到今天所在月份 */}
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'var(--md-spacing-3)' }}>
        <Button variant="tonal" size="sm" onClick={() => { const d = new Date(); setView({ y: d.getFullYear(), m: d.getMonth() }); }}>
          回到本月
        </Button>
      </div>
    </Sheet>
  );
}
