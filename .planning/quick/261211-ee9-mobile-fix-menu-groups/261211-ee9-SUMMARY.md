---
phase: 261211-ee9-mobile-fix-menu-groups
plan: 01
subsystem: 点菜入口页 + 移动端缺陷修复 + 分组分类全链路
tags: [mobile-fix, css, group-category, seed, entry-page, guest-order, filter]
requires:
  - categories 表 + dish_categories 关联（既有）
  - categories.parent_id 层级机制（既有，cuisine→region 同款）
  - GET /api/dishes 逗号分隔 ID 筛选模式（既有 tastes/seasons）
provides:
  - type=group 三个分组分类（主食/零食/饮品）幂等 seed（create_group_categories）
  - GET /api/dishes?groups= 服务端分组筛选（主查询 + count 镜像）
  - OrderPage 入口页状态机（pick→browse）+ groups 服务端筛选
  - GuestOrderPage 入口页 + 前端 dishCatIds 分组过滤
  - 高级筛选面板标签按当前分组隔离（两页一致）
  - AdminCategoriesPage 口味/季节父分组归属链路
  - Icon 注册表 cookie/local-cafe；api.getDishes groups 序列化
affects:
  - ChefDishesPage/AdminDishesPage/AdminIngredientsPage（filter-action-row 移动端换行，共用 class）
  - 菜品表单分组区块归属（ChefDishesPage dishCategoryTypes 自动展示 group 区块）
tech-stack:
  added: []
  patterns:
    - 入口页 stage 状态机（pick/browse 两态，reload 复用 buildParams 依赖链）
    - 标签隔离 filter（!cat.parent_id || cat.parent_id === activeGroupId）
    - Icon 注册表扩展遵循 D-EMOJI-01 verified-dist 模式
key-files:
  created:
    - backend/tests/test_dish_group_filter.py
  modified:
    - frontend/src/css/styles.css
    - frontend/src/pages/OrderPage.jsx
    - frontend/src/pages/GuestOrderPage.jsx
    - frontend/src/pages/AdminCategoriesPage.jsx
    - frontend/src/contexts/CategoriesContext.jsx
    - frontend/src/components/primitives/Icon.jsx
    - frontend/src/api/client.js
    - backend/app/initial_data.py
    - backend/app/main.py
    - backend/app/services/dish_service.py
    - backend/app/routers/dishes.py
decisions:
  - groups 过滤在 count_query 同步镜像（照 seasons 既有模式），保证 total/分页一致 — 计划未明确指出 count 侧，测试抓到后按 Rule 2 补齐
  - OrderPage 分组切换 reload 走 buildParams(activeGroupId) 依赖链复用既有 loadDishes effect，不新增独立 effect — 避免切换时双请求（计划建议的 ref 守门方案与既有架构叠加会产生双请求）
  - api.getDishes 补 groups 白名单序列化（镜像 regions/cuisines）— 计划假设 params.set(URLSearchParams) 但 buildParams 实为普通对象
  - 入口页按钮图标新增 cookie(零食)/local-cafe(饮品) 进 Icon 注册表，主食复用既有 ramen-dining
  - 「我全都要」与切分组统一走 handlePickGroup(null)（清空筛选），与返回入口 handleBackToPick 清空逻辑一致
metrics:
  duration: ~7.5min
  completed: 2026-12-11T02:37:12Z
  tasks: 3
  commits: 3
---

# Quick Task 261211-ee9: 移动端缺陷修复 + 分组分类与点菜入口页 Summary

**One-liner:** 修复 .filter-action-row 移动端溢出裁切与确认订单日期胶囊溢出，新增 type=group 分组分类全链路（幂等 seed → GET /api/dishes?groups= 过滤 → OrderPage/GuestOrderPage 双端入口页「我饿了/我馋了/我渴了/我全都要」→ 标签按分组隔离 → AdminCategoriesPage 父分组归属），附 3 个自动化测试。

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | 移动端 CSS 缺陷修复 — 筛选栏换行对齐 + 日期胶囊换行 | dbed0bc | frontend/src/css/styles.css, frontend/src/pages/OrderPage.jsx |
| 2 | 后端 group 分类支持 — 幂等 seed + groups 筛选参数 | e29115c | backend/app/initial_data.py, backend/app/main.py, backend/app/services/dish_service.py, backend/app/routers/dishes.py, backend/tests/test_dish_group_filter.py |
| 3 | 前端入口页与分组筛选 — OrderPage + GuestOrderPage + CategoriesContext + AdminCategoriesPage | 552084f | frontend/src/contexts/CategoriesContext.jsx, frontend/src/pages/OrderPage.jsx, frontend/src/pages/GuestOrderPage.jsx, frontend/src/pages/AdminCategoriesPage.jsx, frontend/src/components/primitives/Icon.jsx, frontend/src/api/client.js |

## Verification Results

1. ✅ `cd backend && uv run pytest tests/test_dish_group_filter.py -x -q` — **3 passed**（seed 幂等 ×1 + groups 过滤行为 ×2）
2. ✅ `cd frontend && npm run build` — 成功（lint 全量基线为红 ≥90 既有错误，按计划以 build 为验证标准）
3. ✅ styles.css 中 `.filter-action-row` 的 `@media (max-width: 768px)` 块存在（flex-wrap + row-gap + var(--md-spacing-4) padding），桌面规则未被修改
4. ✅ 启动流程接入验证：`grep -c create_group_categories` main.py=2（import+调用）/ initial_data.py=1；`ct.type == "group"` dish_service=2（主查询+count 镜像）；`groups=group_ids` 路由=1
5. ✅ 既有调用方零影响：`import app.main; import app.services.guest_service` OK（groups 形参默认 None）；guest 菜品响应 `DishListResponse.categories` 自带 id+type，访客前端过滤无需后端改动
6. ⏸ 手动冒烟（可选，留给 UAT）：手机宽度四管理页筛选栏换行不裁切；确认弹窗日期胶囊换行；入口页三按钮横排、分组过滤正确、「我全都要」可见未归属菜品

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - 缺失正确性逻辑] count_query 缺少 groups 镜像子查询**
- **Found during:** Task 2（首次跑测试即抓到：`groups=[主食id]` 返回 total=2 应为 1）
- **Issue:** 计划要求照抄「按季节筛选」子查询模式新增 groups 块，但只指出了主查询块；seasons 在 count_query 中也有镜像块（dish_service.py L315-329）。漏掉 count 侧会导致 total 不按分组过滤，分页 hasMore 判断错误
- **Fix:** 在 count_query 的 seasons 镜像块后补 groups 镜像块（同款 aliased exists 子查询）
- **Files modified:** backend/app/services/dish_service.py
- **Commit:** e29115c

**2. [Rule 3 - 阻塞修复] api.getDishes 缺 groups 参数序列化**
- **Found during:** Task 3（实现时检查 client.js 发现）
- **Issue:** 计划写的 `params.set('groups', ...)` 假设 buildParams 返回 URLSearchParams，实际它返回普通对象；api.getDishes 手动白名单构造查询串，groups 键会被静默丢弃，服务端筛选永远不生效
- **Fix:** client.js getDishes 中补 `if (params.groups) params.groups.forEach(v => qs.append('groups', v));`（完全镜像 regions/cuisines 既有模式），buildParams 侧 `params.groups = [activeGroupId]`
- **Files modified:** frontend/src/api/client.js（不在计划 files_modified 列表，Rule 3 必要桥接）
- **Commit:** 552084f

**3. [实现方式偏差] OrderPage 分组切换重新加载机制**
- **Found during:** Task 3
- **Issue:** 计划建议「useRef 记录首次挂载 + useEffect 监听 activeGroupId 非首挂载时重拉取」；但把 activeGroupId 加入 buildParams 依赖数组后（计划同时要求），既有 `useEffect [loadDishes]`（queueMicrotask 包裹）已自动触发重拉取——若再加独立 effect，切换分组时两个 effect 都会 fire，产生双请求，与计划自身「避免挂载双请求」目标冲突
- **Fix:** 采用依赖链方案：activeGroupId ∈ buildParams deps → loadDishes 重建 → 既有 effect 自动 reload，挂载/切换均单次请求；set-state-in-effect 约束满足（effect 内仅 queueMicrotask 调异步加载）
- **Files modified:** frontend/src/pages/OrderPage.jsx（handlePickGroup 注释中说明）
- **Commit:** 552084f

**4. [Rule 2/3 - 伴随] Icon 注册表新增 cookie / local-cafe**
- **Found during:** Task 3
- **Issue:** 入口页三按钮需要零食/饮品图标，注册表既有图标无合适语义（restaurant/set-meal 均偏正餐），缺图标则按钮语义不完整
- **Fix:** 按 D-EMOJI-01 既有模式 verified `dist/icons/{cookie,local-cafe}.js` 后新增（Cookie→'cookie' 零食，LocalCafe→'local-cafe' 饮品）；主食复用既有 'ramen-dining'
- **Files modified:** frontend/src/components/primitives/Icon.jsx（不在计划 files_modified 列表）
- **Commit:** 552084f

## Threat Model Compliance

| Threat ID | Disposition | 实施情况 |
|-----------|-------------|---------|
| T-EE9-01 (Tampering, groups 参数) | mitigate | ✅ 已实施：`[int(x) for x in groups.split(",") if x]` 强制 int 化 → SQLAlchemy 参数化 `category_id.in_(groups)`，无字符串拼接 SQL |
| T-EE9-02 (非数字 → 500) | accept | 保持与既有 regions/cuisines/tastes/seasons 参数一致（既有债务，未扩大修复面） |
| T-EE9-03 (访客可见全部分组) | accept | 分组仅为视图组织，不引入新数据暴露面 |

无新增威胁面（client.js 序列化与 Icon 注册表不涉及信任边界变化）。

## Decisions Made

- groups 过滤 count_query 同步镜像，保证 total 与 items 一致（见 Deviation 1）
- 分组切换 reload 复用 buildParams 依赖链，不新增独立 effect（见 Deviation 3）
- 「我全都要」统一走 handlePickGroup(null)，与分组按钮/返回控件共用清空逻辑（计划允许「保持简单一致则同样清空」）
- AdminCategoriesPage 表格「所属种类」列保持仅 cuisine 显示（计划只要求改表单父选项，表格列不动）

## Known Stubs

无 — 所有入口按钮均已 wired 到 handlePickGroup/handleBackToPick，标签隔离与分组过滤逻辑完整，无占位数据。

## UAT Suggestions (Manual Smoke)

1. 手机宽度（≤768px）打开 厨师菜品管理/菜品管理/食材管理/点菜 四页：筛选栏内容换行不裁切，左右 16px 与搜索栏对齐；桌面（>768px）行为不变
2. 点菜页加菜 → 确认订单弹窗：7 个日期胶囊自动换行，不再溢出右缘
3. 首次启动后端：日志出现「✅ 分组分类创建成功 (主食/零食/饮品)」；重启后变「✅ 分组分类已存在，跳过」（幂等）
4. 点菜页（登录/访客）：先见入口页三按钮横排（我饿了=主食/我馋了=零食/我渴了=饮品）+「我全都要」；点入后顶部显示分组名+返回；分组菜单只含归属菜品；高级筛选面板只显示全局标签或归属当前分组的标签，且无「分组」区
5. 分类管理：口味/季节新建/编辑时父分类下拉出现「父分组（可选，归属到主食/零食/饮品）」（选项为主食/零食/饮品）；菜系仍选种类；分组自身无父选择器

## Self-Check: PASSED

- 12 个关键文件全部存在（10 modified + 1 created test + SUMMARY 本身）
- 3 个任务提交全部存在于 dev 分支：dbed0bc / e29115c / 552084f
- 无意外文件删除（git diff --diff-filter=D 空）

## 增量 2：全量菜单筛选分组联动

**验收反馈：** 「我全都要」全量菜单模式下，高级筛选面板无法直接切换分组，必须返回入口页重选。

**改动（commit `c2893a5`，仅前端两页）：**

1. **共享 helper 抽取**：两页新增 `applyGroupSelection(groupId)`（OrderPage 含 `setPage(1)`，GuestOrderPage 纯前端无分页）＝ setActiveGroupId + 清空 selectedFilters/selectedRegion/selectedCuisine；`handlePickGroup`（+setStage('browse')）与 `handleBackToPick`（+setStage('pick')）改为复用，入口页行为不变。换分组统一清空已选标签/种类/菜系，避免不同分组标签体系下的矛盾筛选结果。
2. **面板「分组」区块**：两页高级筛选面板最前（种类区块之前）新增分组区块——「全部」Chip（selected={!activeGroupId}）+ 主食/零食/饮品 Chips（selected={activeGroupId === g.id}），再次点击已选分组 Chip 取消分组。仅 groups.length > 0 时渲染；OrderPage 标签用 getTypeMeta('group').label（「分组」），GuestOrderPage 用内联 typeLabels.group。
3. **联动效果**：点分组 Chip → 菜单立即切换（OrderPage 服务端 groups 参数经 buildParams 依赖链自动重拉取；GuestOrderPage 客户端 filteredDishes 过滤），面板其余标签区块立即切换为该分组标签体系（与入口页进入效果完全一致，activeGroupId 作用域过滤逻辑未动，靠 state 重渲染）；点「全部」/再点已选分组 → 回全量菜单，标签区块恢复全量显示。面板保持打开以便观察标签体系切换。

**验证：**
- ✅ `cd frontend && npm run build` 通过
- ✅ 后端零改动（git diff 仅 frontend/src/pages/ 两文件，+59/-13）
- ✅ `applyGroupSelection` 两页各 5 处（定义 + pick + back + 全部 Chip + 分组 Chip）
- ⏸ 手动冒烟（留 UAT）：全量菜单 → 高级筛选 → 点「饮品」Chip → 菜单立即只剩饮品菜品、标签区块切为饮品体系；再点「饮品」或「全部」→ 恢复全量

**Self-Check: PASSED**（提交 c2893a5 存在于 dev；仅两页面文件入库，.planning/ 未提交）

## 增量 3：分类管理分组隔离与守卫

**验收反馈：** 管理端 /admin/categories 页面出现「分组」tab 且可增删改三个系统分组分类；三个分组的标签配置未隔离，管理不便。

**改动（两个提交）：**

**后端守卫 + 测试（commit `11e1825`）：**
1. `category_service.create_category`：`category_type == 'group'` → `ValueError('分组分类由系统管理，不允许手动创建')`
2. `category_service.update_category`：目标分类 type=group → `'分组分类由系统管理，不允许修改'`；请求把类型改为 group → `'不允许将分类改为分组类型'`（守卫在字段赋值之前，group 分类任何字段都不可改）
3. `category_service.delete_category`：type=group → `'分组分类由系统管理，不允许删除'`（置于子分类检查之前）
4. 路由既有 ValueError→400 转换覆盖三个端点，零改动
5. 新增 `backend/tests/test_group_category_guard.py` 6 用例（走 httpx AsyncClient + 既有 admin_token 鉴权 fixture，seed 走 create_group_categories 真实链路）：create 拒绝 / update 改名拒绝 / update 改 type 拒绝 / delete 拒绝 / taste CRUD 不误伤（201→200→204）/ taste 挂 group 父分类归属链路（scope=主食 新建契约 → parent_id === 主食 id）

**前端分组隔离（commit `71fc376`，仅 AdminCategoriesPage.jsx）：**
1. 类型 tabs 过滤 `t.key !== 'group'`（中文注释说明系统管理语义）
2. 新增 `scopeGroupId` state（null=全部）+ `scopeableTypes` useMemo（`categoryTypes()` 排除 cuisine/ingredient/region/group，对齐点菜页 OrderPage filterTypes 写法与注释）+ `scopeActive` 判定；筛选 Chip 行（全部/主食/零食/饮品，数据源 `allCategories.filter(type==='group')`）仅 `scopeActive && groups.length > 0` 时渲染
3. `filterCategories` 追加 `(!scopeGroupId || c.parent_id === scopeGroupId)` 过滤；切换类型 tab 时重置 scopeGroupId=null（避免跨类型残留）
4. scope 生效：`openCreate` 预置 form.parent_id=scopeGroupId；Modal 隐藏父分组选择器、显示固定提示「归属分组：主食」；`handleSave` 强制 `parent_id = scopeGroupId`（新建预置 + 编辑锁定双保险）。「全部」模式行为与之前完全一致
5. PC 表格新增「所属分组」列（scopeActive 时，parent.name 即分组名）；移动端卡片 secondary 行 scopeActive 时显式标注「归属分组: xxx」；cuisine 既有「所属种类」列不变

**验证：**
- ✅ `cd backend && uv run pytest tests/test_group_category_guard.py` — 6 passed
- ✅ `cd frontend && npm run build` 通过
- ✅ 既有测试冒烟：test_dish_group_filter.py + test_initial_data.py — 9 passed（pytest 9.0.3 环境下；期间 dev 环境曾被外部 `uv sync` 清掉，已用 `uv sync --extra dev` 恢复）
- ✅ 手动链路自检（代码走查 + 测试双确认）：scope=主食 新建 taste → openCreate 预置 parent_id=主食id → handleSave 强制 scopeGroupId → POST 201 且响应 parent_id === 主食 id（test_taste_with_group_parent_created）→ filterCategories 按 parent_id 匹配显示
- ⏸ 手动冒烟（留 UAT）：/admin/categories 无「分组」tab；口味/季节下出现配置分组 Chip 行；scope=主食 列表只显示归属主食的标签；新建弹窗显示「归属分组：主食」且无父选择器；全部模式与之前一致

**环境备注：** 执行期间 backend/.venv 的 dev extras（pytest 等）被外部 `uv sync`（不带 --extra dev）移除导致 spawn 失败，已用 `uv sync --extra dev` 恢复；dev 依赖在 pyproject.toml 中是 optional-dependencies（extras）而非 dependency-groups，裸 `uv sync` 会剥离——已在此记录供后续参考。

**Self-Check: PASSED**（提交 11e1825 / 71fc376 存在于 dev；6 守卫测试 + build 全绿；.planning/ 未提交）
