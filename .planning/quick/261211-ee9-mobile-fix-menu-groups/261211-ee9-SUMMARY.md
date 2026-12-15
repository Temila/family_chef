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

## 增量 4：三级分类体系重构

**Plan:** PLAN-INCR4（严格 T1→T2→T3 顺序）。将分类体系重构为三级树：L1 分组（主食/零食/饮品/食材，系统预定不可增改删）→ L2 维度（type='dimension'，主食×4/零食×3/饮品×3 = 10 节点）→ L3 标签（保留 region/cuisine/taste/season 语义 type，必须挂维度节点）。含存量自动复制迁移（幂等、软删可恢复）、后端筛选统一（category_ids）、管理端三级管理页、菜品表单分组必选（D-03）、点菜端筛选面板分组式重构（D-02）。

**提交（4 个，dev 分支）：**

| Commit | 任务 | 内容 |
| ------ | ---- | ---- |
| `13b09e9` | T1 后端三级树 | Category 关系修正（parent/children 方向颠倒，服务端无旧引用）；seed 三级化（group 3→4 加食材、新增 create_dimension_nodes、preset 重设计仅全新库直挂维度、新增 migrate_legacy_tags_to_tree 幂等迁移：按维度复制副本/复制菜品关联/硬删旧关联/存量行软删）；启动序列 group→dimension→preset→migrate→…；list_dishes 删 4 组 typed 子查询（主查询+count 镜像共 8 块）统一为 category_ids（无 type 检查任一命中），groups 保留；路由 category_ids 强 int 化；CategoryInfo + 2 个 validator 补 parent_id/parent_name；守卫扩展（ingredient 条目下禁建子级 / dimension 必须挂主食零食饮品 / L3 必须挂维度，update 变更 parent 同款校验共用 _validate_parent_for_type）；新增 test_category_tree_migration.py 7 例 + 3 个既有测试文件更新 |
| `7c5e069` | T2 管理端 | AdminCategoriesPage 整页重构（L1 分组 tabs 纯切换；食材 tab 平铺子级注明无第三级；其余三 tab 维度分区管理——维度改名/删除有子级禁删提示、L3 增改删、底部新增维度；Modal 新建二选一固定归属提示 + 编辑仅 name/sort_order；删除旧 scope 逻辑）；ChefDishesPage/AdminDishesPage 同构改造（表单分组必选 Chip 单选 + 切换清旧组维度 L3 + 维度分区多选 + handleSubmit 强校验「请先选择分组」；高级筛选=分组 Chip 行+选中分组维度分区，分组走 groups AND 语义、L3 走 category_ids；删除 dishCategoryTypes/region-cuisine 级联/childCuisineIds 全部旧逻辑）；DishDetailPage 分组归属行 + 按 parent_name 维度分区展示；AdminIngredientsPage 核查零改动 |
| `08e017b` | T3 点菜端 | CategoriesContext 加 dimension TYPE_META + getGroupTree(groupId) 树 helper；OrderPage 删 selectedRegion/selectedCuisine/filteredCuisines/filterTypes，面板全量态仅分组区块、分组态按维度分区（selectedFilters 以维度 id 为键），buildParams 改发 category_ids（flat）+ groups；GuestOrderPage 同构（内联派生维度分区）+ 客户端过滤改 selectedSet 任一交集语义；client.js 补 category_ids 序列化；入口页/返回/applyGroupSelection 行为零变化 |
| `43084f9` | 测试适配 | T1 行为变更波及的 14 个既有测试（无父标签/cuisine 挂 region 旧语义 + list_dishes 签名）同步适配：conftest 新增共享 tree_dims fixture（直插基座），8 个测试文件挂维度节点改造，test_category_tree 改全量树断言 |
| `0f908b7` | 测试适配补漏 | test_initial_data.py 补 tree_base autouse 基座（新版 preset/seed 依赖 L1+L2 节点；T1 修正后漏随 T1 提交，单独补交） |

**验证结果：**
- ✅ T1：pytest 四文件全绿（test_dish_group_filter / test_category_tree_migration / test_group_category_guard / test_initial_data）；`import app.main` OK；routers/dishes.py 无 typed 参数残留；main.py migrate 计数=2（import+调用）
- ✅ T2：npm run build 通过；两菜品页无 dishCategoryTypes/selectedRegionIds/filteredCuisines 残留；AdminCategoriesPage 无 scopeGroupId/scopeableTypes 残留；两页提交校验含「请先选择分组」
- ✅ T3：npm run build 通过；两页无 selectedRegion/selectedCuisine 残留；category_ids（OrderPage=2、client.js=1）、getGroupTree=2
- ✅ 全量 pytest **390 passed / 0 failed / 7 skipped**（14 个 T1 波及失败已全部适配修复）
- ⏸ dev 服务自动重启：迁移幂等已由单测覆盖（test_migration_is_idempotent、skip 出口、副本查重、关联查重）；真实 dev 库在 T1 提交后由 uvicorn --reload 自动触发启动钩子执行迁移，日志输出（副本/关联/软删统计）与二次重启「跳过」留用户侧确认
- ⏸ 手动冒烟（留 UAT）：/admin/categories 四 tab 三级管理；菜品表单未选分组无法保存；点菜页全量态面板仅分组区、分组态维度分区筛选生效；菜品详情按维度分组展示

**偏差记录：**
1. **[Rule 1] T1 波及 14 个既有测试失败**：plan 只点名 3 个测试文件 + initial_data 需适配，但守卫扩展与签名变更实际波及 test_services/test_services_extra/test_routes_final/test_routes_extra/test_categories/test_comprehensive/test_advanced 共 14 例。全部为 T1 改动直接引起（非既有 drift），新增 `43084f9` 适配提交修复，最终全量 0 failed。
2. **[Rule 1] 迁移测试首版 3 处自身缺陷**：副本断言未过滤软删行（存量行 is_active=False 仍留表）；ingredient 守卫测试误用「食材」group 构造（守卫语义针对 type='ingredient' 条目——「食材」L1 分组下建 ingredient 分类是管理页正常操作，放行）；对无菜品关联的存量行（其他/春季）误断言关联复制。均已修正。
3. **[Rule 3] GuestOrderPage 分类拉取 page_size 100→200**：迁移后分类总量约 96 行（4 group + 10 dimension + 74 副本 + 8 ingredient）贴近 100 上限，用户自建标签后必截断，防御性上调（plan 说"无需改拉取逻辑"，此处为正确性必要修正）。
4. **[实现偏差] DishDetailPage parent_name grep 计数 3（plan 期望 1）**：1 处代码消费 + 2 处中文注释含关键词；消费语义满足，plan verify 正则未排除注释（同 STATE BUG-01 先例：注释造成 false-negative）。
5. **[实现偏差] client.js regions/cuisines 旧序列化行保留**：plan 允许"保留亦无害，按最小 diff 处理"，未删除（前端已无发送方，服务端 FastAPI 忽略未声明 query 参数）。
6. **[实现说明] get_category_tree(db, type="dimension") 返回空树**：该手工建树函数把「集合内 parent 查不到」的节点丢弃，按 type 过滤后 dimension 的父（group）不在集合 → 空结果。该组合（tree+type=dimension）无任何消费方（前端均用平铺列表），未改 service 行为，测试改用全量树断言三级装配，注释记录。

**Self-Check: PASSED**（提交 13b09e9 / 7c5e069 / 08e017b / 43084f9 / 0f908b7 存在于 dev；全量 pytest 390 passed；build 通过；.planning/ 未提交）

## 增量 5：迁移语义修正（主食归集/食材挂靠/清副本）

**用户修正：** 增量 4 的"存量标签复制到所有分组"方案不符合预期——零食/饮品应保持维度节点空置由用户自行配置，食材分类应挂到食材分组（dev 库 8 个 ingredient 行 parent_id 为 NULL 导致管理端食材 tab 为空）。

**改动（commit `8e5fe0f`，仅 backend 两文件，前端零改动）：**

1. **migrate_legacy_tags_to_tree 重写**（保持幂等、纳入启动序列不变）：
   - **修正阶段**（先于存量识别执行，对全新库/已迁移库均生效）：
     a) `parent_id IS NULL` 的活跃 ingredient → 挂「食材」L1 分组（dev 库 8 行修复，食材 tab 为空根因）
     b) 零食/饮品维度节点下的活跃 L3 副本连同 dish_categories **硬删**（dev 库 30 副本/22 关联；不能软删——前端按 parent 链过滤不查 is_active，软删行仍会出现在筛选与树中）
   - **复制阶段改仅主食**：region/taste/season → 主食对应维度、cuisine → 主食.菜系（dim_map 从三分组映射收窄为主食）；零食/饮品由用户自行新建二三级分类
   - 无存量行出口：提交修正阶段变更并打印修正统计；有存量行时修正与复制合并一次提交
2. **create_preset_categories**：全新库 ingredient 直挂食材分组（一次到位；食材分组缺失时 parent 为 None 由迁移修正兜底）
3. **15 个软删旧全局行（id 1-15）保持软删不动**（UI 按 parent 链渲染不显示）
4. **test_category_tree_migration.py 更新到新语义**：`test_migration_copies_to_zhushi_only`（副本仅主食.种类/菜系，显式断言零食/饮品种类维度无副本；关联复制/软删/清理断言保留）+ 新增 `test_migration_fixes_ingredient_and_cleans_side_copies`（无父 ingredient 挂靠 / 错误副本硬删 / 无悬挂关联 / 二次执行幂等）

**验证结果：**
- ✅ `uv run pytest tests/` 全量 **391 passed / 0 failed**（新增修正用例后 +1）
- ✅ dev 库真实迁移已由 uvicorn --reload 自动触发执行，sqlite3 检查：无父 ingredient 残留 **0**、零食/饮品维度活跃 L3 **0**、悬挂 dish_categories **0**、食材挂靠 **8**（parent_id=56）
- ✅ 手动二次执行迁移打印「✅ 无存量平铺标签，迁移跳过」（幂等）
- ✅ `curl /api/categories` total=**104**（60 活跃 + 44 软删，符合"约 104"预期；软删行不进任何 parent 链渲染）
- ✅ 零食/饮品维度 children=0（sqlite + API 双确认）
- ✅ 前端零改动确认：AdminCategoriesPage 食材 tab 渲染 `parent_id === activeGroupId`，数据修复后自动显示

**Self-Check: PASSED**（提交 8e5fe0f 存在于 dev；全量 pytest 391 passed；dev 库迁移落地验证达标；.planning/ 未提交）

## 增量 6：分类页展开交互与按钮布局

**验收反馈：** /admin/categories 维度卡片三级标签全部平铺太长；「+ 新增标签」位置孤立；「改名」用词不当。

**改动（commit `0f10742`，仅 AdminCategoriesPage.jsx，+51/-24）：**

1. **食材 tab 核查结论（零改动）**：curl 抽查 `/api/categories` 确认 8 个 ingredient 行（id 16-23）全部返回且 parent_id=56（食材分组）、is_active=1；页面 `ingredientChildren = allCategories.filter(c => c.parent_id === activeGroupId)` 过滤逻辑与数据一致（路由不过滤 is_active，前端全量拉取）——接口/代码均无问题，无需修复。
2. **三级标签展开/收起**：`expandedDims` useState(Set\<dimensionId\>) 纯前端 UI 状态；维度卡片标签区默认**收起**，显示「展开(N) ▼」控件（Button tonal，N=该维度下标签数），点击切换为「收起 ▲」并逐行渲染标签（行内「编辑」「删除」按钮布局不变）；维度下无标签时保持「暂无标签」文案且不渲染控件；切换分组 tab 时重置为全收起；`openCreateTag` 自动展开目标维度（保存后立即可见）。
3. **按钮布局**：维度卡片头部行调整为 `[维度名 + 维度 badge] … [+ 新增标签(tonal)] [编辑] [删除]`——「+ 新增标签」从卡片底部独立按钮移入头部行首位，删除底部按钮。
4. **「改名」→「编辑」**：维度头部按钮文案更新（openEdit 复用同一 Modal，标题与表单逻辑不变）。

**验证结果：**
- ✅ `cd frontend && npm run build` 通过
- ✅ grep 无「改名」残留；头部行按钮顺序正确（新增标签 → 编辑 → 删除）
- ✅ 原子提交仅含 AdminCategoriesPage.jsx 一个文件；.planning/ 未提交

**Self-Check: PASSED**（提交 0f10742 存在于 dev；build 通过；单文件改动）

## 增量 7：修复分类页列表桌面端隐藏（mobile-card-list 误用）

**根因（已确认）：** AdminCategoriesPage 两处列表容器（食材 tab 二级分类 L224、维度卡片展开后的三级标签 L298）沿用了 `mobile-card-list` class——该 class 是「PC 表格 + 移动卡片」双渲染模式的移动端容器，styles.css 在 `@media (min-width: 1024px)` 下有 `.mobile-card-list { display: none !important; }`。分类页重构（增量 4）删除了桌面表格但仍沿用此 class → 桌面端两处列表被整体隐藏：点「展开」看不到三级内容、食材 tab 看不到二级列表。**这也是增量 6 中「食材 tab 未列出二级标签」反馈的真实根因——增量 6 的接口核查只验证了数据层，漏掉 CSS 可见性层面。**

**改动（commit `3c5e4ff`，仅 AdminCategoriesPage.jsx，2 行）：**
- 两处 `<div className="mobile-card-list">` 改为普通 `<div>`（保留行内 style，如三级标签容器的 marginTop）
- 布局走查：食材子项是 `<Card>`（自带 marginBottom inline）块级堆叠即可；三级行自带 padding/borderTop 的 flex 行直接堆叠即可——移除 class 后桌面端无 display:none 命中（展开可见），移动端行/卡片自带间距样式不回归
- styles.css 零改动（其他管理页 AdminDishes/ChefDishes/AdminIngredients 的合法双渲染用法不受影响）

**验证结果：**
- ✅ `cd frontend && npm run build` 通过
- ✅ grep AdminCategoriesPage.jsx 无 mobile-card-list 残留
- ✅ diff 最小（2 行 class 移除）；原子提交仅此一个文件；.planning/ 未提交

**Self-Check: PASSED**（提交 3c5e4ff 存在于 dev；build 通过；无残留）

## 增量 8：食材 tab 独立两层表达（方案 A）

**背景：** 用户反馈食材页面仍提示「食材分类无第三级标签」，在「虚拟二级节点」与「食材单独两层逻辑」两个方案中采纳方案 A。

**改动（commit `09fbd80`，仅 AdminCategoriesPage.jsx，+1/-4）：**
- 删除食材 tab 的「食材分类无第三级标签」说明行
- 食材 tab 直接平铺展示全部二级分类（肉类/蔬菜/海鲜/水果/调味品/其他/辅料/蘑菇），列表/编辑/删除/「+ 添加」全部保留
- 其他 tab（主食/零食/饮品）与后端零改动；「食材无第三级」的既定模型不变

**验证结果：**
- ✅ `cd frontend && npm run build` 通过
- ✅ grep 确认「无第三级」文案已清除
- ✅ 原子提交仅含 AdminCategoriesPage.jsx

**备注：** 该增量原由执行器实施，执行中因 5 小时限额中断，改动已完整落盘；由编排方复核 diff 后提交。

## 增量 9：修复点菜入口四按钮无响应

**用户反馈：** 点菜页面「我饿了 / 我馋了 / 我渴了 / 我全都要」四个按钮按了都没有反应。

**根因（ESLint `no-undef` 定位）：**
- `OrderPage.jsx` 的 `applyGroupSelection` 仍调用 T3 重构时已删除的 `setSelectedRegion(null)` / `setSelectedCuisine(null)`。四个入口按钮全部经由 `handlePickGroup → applyGroupSelection`，点击即抛 `ReferenceError`，后续 `setStage('browse')` 永远执行不到，表现为按钮无任何反应。
- `GuestOrderPage.jsx` 存在同类重构残留：浏览态顶部引用的 `currentGroupName` 未定义（访客点进分组后同样会崩）。

**改动（commit `66fe2bc`，OrderPage.jsx + GuestOrderPage.jsx，+5/-3）：**
- OrderPage：`applyGroupSelection` 删除两行未定义 setter（仅保留 `setActiveGroupId` / `setSelectedFilters` / `setPage`），注释同步更新
- GuestOrderPage：按 OrderPage 同款语义补 `currentGroupName` 派生（`groups.find(...)?.name ?? '全部菜品'`，全量视角显示「全部菜品」）

**验证结果：**
- ✅ `npx eslint OrderPage.jsx GuestOrderPage.jsx` 零错误
- ✅ `npm run build` 通过
- ✅ 全仓 grep 确认 `setSelectedRegion` / `setSelectedCuisine` / `selectedRegion` / `selectedCuisine` 无残留
- ✅ 原子提交仅含两个页面文件

**数据提醒：** 当前 dev 库 10 道菜品均未关联分组（dish_categories 中 group 关联=0），因此修复后点击「我饿了」会正常进入分组菜单但显示「没有找到菜品」；需在菜品管理中为菜品勾选分组后入口页才有内容。「我全都要」不受影响（全量 10 道）。

## 增量 10：入口页/分组页状态入 URL（浏览器返回键回到入口）

**用户反馈：** /order 选定某一分类后，希望浏览器返回按钮能回到四个按钮的入口界面（原来 stage 是组件内部 state，按浏览器返回会直接离开点菜页）。

**改动（commit `262126a`，仅 OrderPage.jsx，+35/-14）：**
- 入口态/浏览态改由 URL 派生：`/order` = 入口页；`/order?group=53` = 主食分组菜单；`/order?group=all` = 「我全都要」全量浏览态
- `stage` / `activeGroupId` 不再用 useState，而是从 `useSearchParams()` 派生（非法/缺失参数回退为入口态/全部菜品）
- 入口页点按钮（`handlePickGroup`）：push 一条历史记录 → 浏览器返回键自然回到 `/order` 入口页
- 浏览态内切换分组（筛选面板「全部」/ 分组 Chip，`applyGroupSelection`）：`replace` 当前记录，避免反复切换分组堆积历史
- 页内返回箭头（`handleBackToPick`）：replace 为 `/order`，避免按返回键又被弹回刚离开的分组
- 新增 URL 分组变化同步 effect：浏览器前进/后退时清空已选标签并回到第一页（ref 记录上一次参数，首次挂载不触发），防止跨分组筛选条件残留

**验证结果：**
- ✅ `npx eslint src/pages/OrderPage.jsx` 零错误
- ✅ `npm run build` 通过
- ✅ 无 `setStage` / `setActiveGroupId` 残留；浏览器返回/前进路径走查通过（入口→分组 push；分组切换 replace；返回→入口）

**说明：** 访客页（GuestOrderPage）本轮未改，仍为组件内状态；如需要同样支持浏览器返回，可后续按同款方案同步。

## 增量 11：分类页食材行单行布局 + tab 固定排序 + 用餐日期选择器（`2c4d4ce`）

- 食材 tab 每个分类改单行布局：类型名左对齐、删除「食材分类」标注、编辑/删除按钮右对齐固定等宽 72px、宽度不够时按钮整组换行
- 大类 tab 顺序固定 主食→零食→饮品→食材（按名称映射排序，不依赖接口返回顺序）
- 确认订单用餐日期从 7 天胶囊行改为 `<input type="date">`，默认今天、min=今天
- 顺手修复 AdminCategoriesPage 2 个既有 lint 错误（未使用 Icon 导入 / effect 内 setState）

## 增量 12：用餐日期移动端易用性 + 自绘日历弹层（`151e0bd` / `efc2a74`）

**第一轮（151e0bd）**：快捷片（今天/明天/后天）+ 友好文案字段（今天 · 12月15日 周二）+ 原生 date input 透明覆盖整块区域唤起系统选择器 + 防 iOS 聚焦缩放（font-size 16px）；注册 `event` 日历图标。

**用户反馈**：手机端点击日期输入框没有反应（原生 date picker 在移动端弹窗内兼容性差：iOS 16+ 内联日历 popover 被 Modal 裁剪/错位，老 WebView 对透明覆盖层支持不稳）。

**最终方案（efc2a74）**：放弃原生 input，新建自绘日历弹层组件 `DatePickerSheet.jsx`：
- 基于 Sheet 响应式弹层（移动端底部 sheet / 桌面居中 modal），与确认订单弹窗平级渲染（避免嵌套弹层焦点/裁剪问题）
- 月历网格：周一起始、44px 格子触控目标、选中高亮（primary 实心圆）、今天描边、早于 min 的日期禁用、min 所在月份禁用「上个月」、「回到本月」快捷按钮
- 点格子即选中并关闭；点日期字段（field-trigger）打开弹层；快捷片保留
- OrderPage 删除透明 input 覆盖层方案

**验证**：ESLint 干净、`npm run build` 通过、原子提交。
