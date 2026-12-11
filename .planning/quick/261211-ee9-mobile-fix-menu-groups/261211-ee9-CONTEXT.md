# Quick Task 261211-ee9: 移动端缺陷修复 + 最高级分类(主食/零食/饮品)与点菜入口页 - Context

**Gathered:** 2026-12-11
**Status:** Ready for planning

<domain>
## Task Boundary

两部分工作：

**A. 两个移动端缺陷修复**（用户截图在 `defects/` 目录）：
1. 筛选栏错位 — 截图为厨师菜品管理页（ChefDishesPage）：`.filter-action-row` 一行塞入「全部/已上架/未上架 + 高级筛选 + 解析文本 + +添加」，flex 不换行 + `padding: 0 48px`，内容溢出容器被裁切。同一 class 也用于 OrderPage / AdminDishesPage / AdminIngredientsPage。
2. 时间错位 — OrderPage 确认订单弹窗：7 个日期胶囊（今天/明天/后天/12-14…）`display: flex` 无换行，被挤压成圆形、横向溢出弹窗右缘（截图证实）。

**B. 功能增强 — 最高级分类 + 点菜入口页**：
- 所有菜品新增一个最高级分类维度：主食 / 零食 / 饮品。
- 进入点菜页面时先显示入口页：三个方形大按钮横向排布（我饿了=主食 / 我馋了=零食 / 我渴了=饮品），下方一个长方形横向按钮「我全都要」进入全量菜单。
- 点击后菜单自动筛选为对应种类。
- 三个高级分类下各自设置对应的标签集：标签可归属到某个分组（如「咖啡」只归属饮品），筛选面板中当前分组下只显示归属该分组的标签（含未归属任何分组的全局标签）。

</domain>

<decisions>
## Implementation Decisions（用户已确认）

### 缺陷修复范围
- 筛选栏修复作用于 `.filter-action-row` 全局 CSS（覆盖 4 个页面），移动端允许换行、padding 对齐其他区块（16px 而非 48px）。
- 时间错位修复 = 确认订单弹窗日期胶囊容器加 `flexWrap: 'wrap'`。

### 入口页应用范围
- 访客点菜页（GuestOrderPage，邀请链接打开）**也要**入口页 — 用户确认。
- 登录用户点菜页（OrderPage）同样应用（admin 预览模式同样走入口页）。

### 返回导航
- 进入具体菜单后需提供**页内返回控件**（用户选择）：菜单顶部显示当前分组 + 返回入口页重选的按钮。

### 分组数据模型（Claude 设计，用户未反对）
- 新增分类 type `group`（主食/零食/饮品），完全复用现有 `categories` 表 + `dish_categories` 关联，**无需数据库迁移**（纯数据 seeding，`initial_data.py` 幂等写入）。
- 菜品归属分组：复用现有 `category_ids` 机制（菜品表单按 categoryTypes 自动出现新分组区块，ChefDishesPage 的 dishCategoryTypes 只排除 ingredient，会自动展示）。
- 未归属任何分组的菜品只出现在「我全都要」全量菜单中。
- 标签归属分组：复用 `categories.parent_id`（标签的 parent 指向某个 group 分类）— 与 cuisine→region 层级机制一致，无需改表。

### 筛选实现
- OrderPage（服务端分页）：后端 `GET /api/dishes` 新增 `groups` 查询参数（逗号分隔 ID），过滤逻辑完全照抄现有 tastes/seasons 的子查询模式。
- GuestOrderPage（一次性加载 + 前端过滤）：分组过滤在前端 JS 完成（与该页现有过滤架构一致）。
- 入口分组**不出现**在高级筛选面板里（filterTypes 排除 `group`），分组由入口页控制。
- 高级筛选面板中标签按当前分组隔离：parent_id 为 null（全局）或等于当前分组 id 的标签才显示。

</decisions>

<specifics>
## Specific Ideas

- 按钮文案（用户原文）：我饿了 / 我馋了 / 我渴了 / 我全都要。
- 入口页按钮：三个方形大按钮横向排布；「我全都要」为下方长方形横向按钮。
- 现有代码关键位置：
  - `.filter-action-row` CSS：`frontend/src/css/styles.css:109-111`
  - OrderPage 日期胶囊：`frontend/src/pages/OrderPage.jsx` 确认订单弹窗（约 L667，`display: 'flex'` 无 wrap）
  - 分类类型元数据：`frontend/src/contexts/CategoriesContext.jsx` TYPE_META；GuestOrderPage 内联 typeLabels
  - 后端过滤模式：`backend/app/services/dish_service.py` list_dishes 的 tastes/seasons 子查询（L175-206）
  - 后端路由参数解析：`backend/app/routers/dishes.py` L33-54
  - seeding：`backend/app/initial_data.py` 预置分类（幂等，按 type 查重）
  - Admin 分类管理 parent 选项：`frontend/src/pages/AdminCategoriesPage.jsx` L111（当前仅 cuisine 可选 region 为父）

</specifics>

<canonical_refs>
## Canonical References

- 缺陷截图：`defects/移动端筛选栏错位.jpg`、`defects/移动端时间选择错位.jpg`
</canonical_refs>
