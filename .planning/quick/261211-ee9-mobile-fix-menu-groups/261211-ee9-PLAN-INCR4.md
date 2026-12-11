---
phase: 261211-ee9-mobile-fix-menu-groups
plan: 04
type: execute
wave: 1
depends_on: ["261211-ee9-01", "261211-ee9-02", "261211-ee9-03"]
files_modified:
  - backend/app/models/category.py
  - backend/app/initial_data.py
  - backend/app/main.py
  - backend/app/services/category_service.py
  - backend/app/services/dish_service.py
  - backend/app/routers/dishes.py
  - backend/app/schemas/dish.py
  - backend/tests/test_dish_group_filter.py
  - backend/tests/test_group_category_guard.py
  - backend/tests/test_category_tree_migration.py
  - frontend/src/pages/AdminCategoriesPage.jsx
  - frontend/src/pages/ChefDishesPage.jsx
  - frontend/src/pages/AdminDishesPage.jsx
  - frontend/src/pages/DishDetailPage.jsx
  - frontend/src/contexts/CategoriesContext.jsx
  - frontend/src/pages/OrderPage.jsx
  - frontend/src/pages/GuestOrderPage.jsx
  - frontend/src/api/client.js
autonomous: true
requirements: [EE9-INCR4]
user_setup: []

must_haves:
  truths:
    - "启动后库中存在 4 个 L1 分组（主食/零食/饮品/食材）与 10 个 L2 维度节点（主食×4 / 零食×3 / 饮品×3），存量全局标签在各分组对应维度下有副本，旧全局行及其菜品关联被清理"
    - "GET /api/dishes?category_ids= 按标签 ID 过滤（不限 type），groups 参数继续生效；菜品详情 categories 带 parent_id/parent_name"
    - "管理端分类页按 L1 tab → 维度分区 → L3 三级管理；分组不可增改删；食材分类下不可建子级；有子级的维度不可删"
    - "菜品表单必须先选主食/零食/饮品之一，选中后仅展示该分组的维度分区；存量无分组菜品编辑被强制补选"
    - "点菜页（登录/访客）全量模式筛选面板仅显示分组选择区，选中分组后展开该分组的维度→标签区"
  artifacts:
    - path: "backend/app/initial_data.py"
      provides: "三级 seed（4 L1 + 10 L2 + 预置 L3）与幂等迁移 migrate_legacy_tags_to_tree"
      contains: "migrate_legacy_tags_to_tree"
    - path: "backend/app/services/dish_service.py"
      provides: "category_ids 通用过滤（主查询 + count 镜像）替换 4 组 typed 子查询"
      contains: "category_ids"
    - path: "backend/app/schemas/dish.py"
      provides: "CategoryInfo.parent_id / parent_name"
      contains: "parent_name"
    - path: "backend/tests/test_category_tree_migration.py"
      provides: "迁移幂等 + 副本/关联/清理断言 + 守卫扩展"
      min_lines: 80
    - path: "frontend/src/contexts/CategoriesContext.jsx"
      provides: "getGroupTree(groupId) 树 helper + dimension TYPE_META"
      contains: "getGroupTree"
  key_links:
    - from: "frontend/src/pages/OrderPage.jsx"
      to: "backend/app/routers/dishes.py"
      via: "buildParams → api.getDishes → category_ids Query → dish_service exists 子查询"
      pattern: "category_ids"
    - from: "backend/app/schemas/dish.py"
      to: "frontend/src/pages/DishDetailPage.jsx"
      via: "CategoryInfo.parent_name（依赖 selectinload(Category.parent) 预加载）"
      pattern: "parent_name"
    - from: "backend/app/main.py"
      to: "backend/app/initial_data.py"
      via: "启动序列：group → dimension → preset → migrate"
      pattern: "migrate_legacy_tags_to_tree"
---

# 增量 4：分类体系三级分层重构（L1 分组 → L2 维度 → L3 标签）

<objective>
将分类体系重构为三级树：主食/零食/饮品/食材为 L1（系统预定不可增改删），种类/菜系/季节/口味为 L2 维度节点（type='dimension'，按分组独立存在，可增删改），具体标签为 L3（保留 region/cuisine/taste/season 语义 type，挂维度节点）。含存量自动复制迁移（幂等）、后端筛选参数统一（category_ids）、管理端三级管理页、菜品表单分组必选、点菜端筛选面板分组式重构。

Purpose: 现有「全局平铺标签 + 分组归属」模型无法表达「同一名词在不同分组下有不同标签集」（如菜系只在主食存在），三级树是分组点菜体验的数据底座。
Output: 上述 18 个文件的修改 + 1 个新测试文件 + 幂等迁移在现有 dev 库安全落地（dev 服务 uvicorn --reload 运行中，改后端自动重启触发启动钩子）。
</objective>

<execution_context>
@~/.config/opencode/get-shit-done/workflows/execute-plan.md
</execution_context>

<context>
@.planning/quick/261211-ee9-mobile-fix-menu-groups/261211-ee9-CONTEXT.md
@.planning/quick/261211-ee9-mobile-fix-menu-groups/261211-ee9-SUMMARY.md
@backend/app/initial_data.py
@backend/app/services/category_service.py
@backend/app/services/dish_service.py
@backend/app/routers/dishes.py
@backend/app/schemas/dish.py
@backend/app/models/category.py
@frontend/src/contexts/CategoriesContext.jsx
</context>

<tasks>

<task type="auto">
  <name>Task 1: 后端三级树 — 模型修正 + seed/迁移重构 + category_ids 筛选 + 序列化 + 守卫 + 测试</name>
  <files>backend/app/models/category.py, backend/app/initial_data.py, backend/app/main.py, backend/app/services/category_service.py, backend/app/services/dish_service.py, backend/app/routers/dishes.py, backend/app/schemas/dish.py, backend/tests/test_dish_group_filter.py, backend/tests/test_group_category_guard.py, backend/tests/test_category_tree_migration.py</files>
  <action>
**1. Category 模型关系修正**（backend/app/models/category.py）：
现 `children = relationship("Category", backref="parent", remote_side=[id])` 的属性名与方向颠倒（remote_side=[id] 使 `.children` 实际返回父对象）。改为 `parent = relationship("Category", remote_side=[id], backref="children")`。改前先 `grep -rn "\.children\|\.parent" backend/app --include="*.py"` 确认无服务端代码引用旧属性（category_service.get_category_tree 手工按 parent_id 建树，不依赖关系属性；如有引用一并修正）。

**2. initial_data.py 三级 seed + 迁移**（全中文注释）：
- `create_group_categories()`：预置列表 3→4（主食/零食/饮品/**食材**），幂等逻辑不变（type=group 按 name 查重，parent_id=None）。
- 新增 `create_dimension_nodes()`：type='dimension'，parent=对应 L1 id，幂等按 (type='dimension', name, parent_id) 查重。预置：主食×（种类/菜系/季节/口味）、零食×（种类/季节/口味）、饮品×（种类/季节/口味）= 10 个节点。
- `create_preset_categories()` 重设计：若库中除 type='group'/'dimension' 外已有任何分类 → 打印跳过（存量库走迁移）；否则（全新库）将原 region/taste/season 预置列表直接创建为 L3（保留语义 type，parent=主食对应维度节点 id），cuisine 列表创建为 parent=主食.菜系 节点。删除原有的「region 全局行 + cuisine 挂 region」两段式逻辑。
- 新增 `migrate_legacy_tags_to_tree()`（幂等，存量库专用）：
  a. 识别存量行：`is_active == True` 且（type in (region, taste, season) 且 parent_id IS NULL）或（type='cuisine' 且其 parent 是存量 region）。无存量行 → 打印跳过返回（幂等出口）。
  b. 按维度复制（D-01 自动复制）：region → 主食/零食/饮品的「种类」维度下各一份；taste → 各组「口味」维度下；season → 各组「季节」维度下；cuisine → 仅主食「菜系」维度下（副本 parent=主食.菜系）。副本查重按 (type, name, parent_id)，已存在则跳过。
  c. 菜品关联复制：对每条指向存量行 id 的 DishCategory，为该存量行的每个副本插入同 dish_id 的新 DishCategory（dish_id+category_id 查重，避免与既有副本关联冲突）。
  d. 清理：删除所有指向存量行 id 的 DishCategory 关联行（硬删关联），存量 Category 行置 `is_active=False`（软删，与服务层删除语义一致）。
  e. 提交一次，打印迁移统计（副本数/关联复制数/清理行数）。
- `create_seed_test_dishes()`（L462-514 区域）：原 `Category.type == "region"` 查询改为查询「主食.种类 维度节点下的 L3 region 标签」（按维度节点 id 过滤）；每道测试菜品除 L3 标签外再随机关联一个 L1 分组（主食/零食/饮品），保证测试菜品出现在分组菜单。dimension/region 不存在时打印跳过（守卫保留）。
- 若 `create_preset_ingredients`/`create_initial_data` 无需变动则不动。

**3. main.py 启动序列**（L276-287）：改为 create_initial_data → create_group_categories → create_dimension_nodes → create_preset_categories → migrate_legacy_tags_to_tree → create_preset_ingredients → create_seed_test_dishes（import 与调用同步更新）。

**4. dish_service.list_dishes 筛选统一**：
- 签名删除 regions/cuisines/tastes/seasons 四参数，新增 `category_ids: Optional[List[int]] = None`（置于 groups 参数之前）。
- 删除主查询与 count_query 中 region/cuisine/taste/season 共 8 个 typed exists 块，替换为单一通用块（主查询一块 + count 镜像一块，照抄 groups 块模式）：exists(select(dc.id).where(and_(dc.dish_id == Dish.id, dc.category_id.in_(category_ids))))——**无 Category join、无 type 检查**（锁定决策）。
- groups 参数及其主查询 + count 镜像两块原样保留。
- get_dish_by_id 与 list_dishes 两处 options 链补一段：`.selectinload(Dish.categories).selectinload(DishCategory.category).selectinload(Category.parent)`（parent_name 序列化依赖，避免 async 惰性加载报错）。
- guest_service.py 调用点已核查：仅传 search/target_chef_id，签名变更零影响，不改。

**5. routers/dishes.py**：
- list_dishes 路由删除 regions/cuisines/tastes/seasons 四个 Query 参数及其解析行（L33-37、L52-55、L62-65），新增 `category_ids: Optional[str] = Query(None, description="标签分类 ID 列表，逗号分隔")` + `[int(x) for x in category_ids.split(",") if x]` 解析（强 int 化，延续 T-EE9-01 缓解），service 调用传 `category_ids=...`。
- create/update 两处手工构造的 categories 列表（L174-181、L256-263）每项增加 `'parent_id': dish_cat.category.parent_id` 与 `'parent_name': dish_cat.category.parent.name if dish_cat.category.parent else None`；两处 reload 查询的 options 链同样补 `.selectinload(Category.parent)`。

**6. schemas/dish.py**：CategoryInfo 增加 `parent_id: Optional[int] = None`、`parent_name: Optional[str] = None`；`map_dish_categories` 与 `map_categories` 两个 validator 的 emit 字典补这两键（dc.category.parent 已由 selectinload 预加载）。

**7. category_service.py 守卫扩展**（group 守卫三处保留不动）：
- create_category 新增：a) parent 存在且 parent.type == 'ingredient' → `ValueError('食材分类下不允许创建子分类')`；b) `category_type == 'dimension'` 时 parent 必须存在且 type='group' 且 parent.name != '食材'（食材分组无维度），否则 `ValueError('维度必须归属主食/零食/饮品分组')`；c) `category_type in ('region','cuisine','taste','season')` 时 parent 必须存在且 type='dimension'，否则 `ValueError('标签必须归属维度分类')`。
- update_category：现 group 双守卫保留；当请求变更 parent_id 时按 create 同款规则校验新 parent 类型（dimension→group、L3→dimension、ingredient 父拒绝）。
- delete_category：group 守卫保留；既有子分类检查天然实现「有子级的维度禁删」，无需新增。

**8. 测试**：
- 更新 test_dish_group_filter.py：test_create_group_categories_idempotent 断言 3→4（含食材）；两处 groups 过滤测试兼容（seed 链路不变，只需 create_dimension_nodes 不参与断言即可）。
- 更新 test_group_category_guard.py 第 6 例（taste 挂 group 父）：新守卫下挂 group 会被 400，改为挂「主食.种类」dimension 节点创建，断言 parent_id === 维度节点 id；其余 5 例不动。
- 新增 backend/tests/test_category_tree_migration.py（沿用 test_dish_group_filter.py 的 patch_session_factory/enable_seed_env fixture 套路）：
  - 构造存量数据（全局 region/taste/season + 挂 region 的 cuisine + 菜品关联），先跑 create_group_categories + create_dimension_nodes，再跑 migrate_legacy_tags_to_tree；
  - 断言：副本存在性（「中餐」在主食.种类与饮品.种类下各一份、某 cuisine 仅在主食.菜系下）；菜品关联复制到所有副本；存量行 is_active=False；指向存量行的 DishCategory 已清理；
  - 幂等：第二次执行后再断言副本数不变；
  - 守卫扩展：ingredient 父下 create 400、dimension CRUD 放行（走 httpx AsyncClient + admin_token fixture，照 test_group_category_guard.py 模式）；
  - category_ids 过滤：list_dishes(category_ids=[L3 id]) 命中/不传返回全部（可并入本文件）。
- test_initial_data.py 若因 seed 序列变化受影响则同步修正。

环境注意（增量 3 教训）：跑 pytest 前若报 spawn 失败先 `cd backend && uv sync --extra dev` 恢复 dev extras。
  </action>
  <verify>
    <automated>cd backend &amp;&amp; uv run pytest tests/test_dish_group_filter.py tests/test_category_tree_migration.py tests/test_group_category_guard.py tests/test_initial_data.py -q &amp;&amp; uv run python -c "import app.main" &amp;&amp; ! grep -n "regions=region_ids\|cuisines=cuisine_ids\|tastes=taste_ids\|seasons=season_ids" app/routers/dishes.py &amp;&amp; grep -c "migrate_legacy_tags_to_tree" app/main.py | grep -qx "2"</automated>
  </verify>
  <done>pytest 四文件全绿（含新增迁移/守卫/category_ids 测试）；main.py 启动序列含 migrate（import+调用）；routers/dishes.py 无 typed 参数残留；CategoryInfo 带 parent_id/parent_name；dev 服务自动重启后启动日志显示迁移/seed 输出且二次重启显示跳过（幂等）</done>
</task>

<task type="auto">
  <name>Task 2: 管理端 — AdminCategoriesPage 三级重构 + 两菜品页表单/筛选分组化 + DishDetailPage 维度展示</name>
  <files>frontend/src/pages/AdminCategoriesPage.jsx, frontend/src/pages/ChefDishesPage.jsx, frontend/src/pages/AdminDishesPage.jsx, frontend/src/pages/DishDetailPage.jsx</files>
  <action>
**1. AdminCategoriesPage.jsx 整页重构**：
- 类型 tabs 换为 L1 分组 tabs：数据源 `allCategories.filter(c => c.type === 'group')`（主食/零食/饮品/食材），tab 纯切换无任何增改删控件（L1 系统预定）。
- 食材 tab：平铺其子级 `allCategories.filter(c => c.parent_id === 食材id)`（type='ingredient' 保持），每项改名/删除 + 「新增食材分类」（type='ingredient'，parent=食材 id）；无第三级入口，页面注明文案「食材分类无第三级标签」。
- 其余三 tab 按维度分区：dimensions = `allCategories.filter(c => c.type === 'dimension' && c.parent_id === 当前组id)`；每维度一个 section——头部显示维度名 + 改名/删除按钮（该维度下有子级时删除按钮禁用 + 提示「该维度下有标签，无法删除」）；维度体内列出其子级 L3 标签（增/改/删）；页面底部「+ 新增维度」入口。
- Modal 改造：删除旧 scopeGroupId/scopeableTypes/通用父分类下拉逻辑；新建模式二选一——「新增维度」（type='dimension'，固定提示「归属分组：主食」，parent=组 id）或「维度下新增标签」（固定提示「归属维度：种类」，parent=维度 id，type 按维度映射：种类→region、菜系→cuisine、口味→taste、季节→season）；编辑模式仅允许改 name/sort_order（type/parent 锁定不提交）。全中文文案。

**2. ChefDishesPage.jsx + AdminDishesPage.jsx 同构改造**（两文件保持既有复制模式，改动一致）：
- 表单新增「分组（必选）」控件：三个 Chip（主食/零食/饮品）单选，选中值即 form.category_ids 中的 group id（切换分组时从 category_ids 移除旧组 id 及其维度下已选 L3 id，避免跨组脏数据）；派生 state：`formGroup = category_ids 中 type==='group' 的 id`（从 allCategories 反查）。
- 选中分组后渲染维度分区：dimensions = `allCategories.filter(c => c.type === 'dimension' && c.parent_id === formGroup)`，每维度下列 children L3 多选 toggle 进 form.category_ids（D-03）。未选分组时该区域显示提示「请先选择分组」。
- 删除旧平铺区块与级联：dishCategoryTypes 定义、selectedRegionIds/filteredCuisines/advFilteredCuisines（L221-229 一带）、childCuisineIds 删除级联（L571 一带）、L577 与 L810-813 的 dishCategoryTypes 区块循环。
- 提交校验：handleSubmit 中若 category_ids 不含恰好一个 group 类型 id → toast「请先选择分组（主食/零食/饮品）」并阻止提交（存量无分组菜品编辑时同样强制补选，D-03）。
- 高级筛选分组化：筛选面板结构 = 分组 Chip 行（含「全部」）+ 选中分组的维度分区（仅该组 L3 可选）；advCategoryIds 语义不变（L3 id 平铺数组）。loadDishes 参数（L100-106）整段替换为 `if (advCategoryIds.length > 0) params.category_ids = advCategoryIds;`（删掉 `params[t.key + 's']` 循环与 dishCategoryTypes 依赖）。
- 菜品列表行的分类徽标展示如有按 type 平铺的逻辑，执行时核查并按「分组名 + 维度分组」兼容调整。

**3. DishDetailPage.jsx 分类展示**：
- dishCategoryGroups（L118-125）重写：不再遍历 categoryTypes()；改为 (a) 分组归属 = dish.categories 中 type==='group' 的项，单独一行展示（icon + 名称）；(b) 维度分区 = dish.categories 中 type in (region/cuisine/taste/season) 的项按 `c.parent_name` 分组为 [{dimensionName, items}]（parent_name 由后端 CategoryInfo 提供，空值兜底显示「其他」）。
- 清理不再使用的 categoryTypes import（如 getTypeMeta 仍用则保留）。

**4. AdminIngredientsPage.jsx 核查（预期零改动）**：数据源 getByType('ingredient') 在 L2 改挂食材分组后 type 不变，页面逻辑不依赖 parent 结构；执行时 grep 确认该文件无 parent_id 消费即可，不动代码。

**不受影响核查结论**（已确认，无需改动）：PreferencesPage / WishAdvanceModal / UserFavoritesPage 仅按名称搜索菜品/食材，不消费分类结构；ingredient_extractor 按名称字符串匹配食材分类（名称未变）；WishFormModal 无分类结构依赖。

Icon.jsx：本任务/任务 3 的 TYPE_META 图标均为 emoji 字符串（如 dimension: '🗂️'），不涉及 Icon 注册表；仅当执行中发现某入口按钮确需新 SVG 图标时，按 D-EMOJI-01 模式（verified dist/icons/* 后注册）补注册。
  </action>
  <verify>
    <automated>cd frontend &amp;&amp; npm run build &amp;&amp; ! grep -n "dishCategoryTypes\|selectedRegionIds\|filteredCuisines" src/pages/ChefDishesPage.jsx src/pages/AdminDishesPage.jsx &amp;&amp; ! grep -n "scopeGroupId\|scopeableTypes" src/pages/AdminCategoriesPage.jsx &amp;&amp; grep -c "parent_name" src/pages/DishDetailPage.jsx | grep -qx "1"</automated>
  </verify>
  <done>build 通过；两菜品页无 dishCategoryTypes/级联残留且提交校验含「请先选择分组」；AdminCategoriesPage 无旧 scope 逻辑、按 L1 tab→维度分区→L3 三级渲染；DishDetailPage 消费 parent_name 按维度分组展示并显示分组归属；/admin/ingredients 页面行为不变</done>
</task>

<task type="auto">
  <name>Task 3: 点菜端 — CategoriesContext 树 helper + OrderPage/GuestOrderPage 筛选面板分组式重构 + client.js 序列化</name>
  <files>frontend/src/contexts/CategoriesContext.jsx, frontend/src/pages/OrderPage.jsx, frontend/src/pages/GuestOrderPage.jsx, frontend/src/api/client.js</files>
  <action>
**1. CategoriesContext.jsx**：
- TYPE_META 增加 `dimension: { label: '维度', icon: '🗂️' }`（其余条目原样保留，region 标签『种类』文案不动——展示优先用维度节点名）。
- 新增 `getGroupTree(groupId)` useCallback（依赖 allCategories）：返回 `[{ dimension, children }]`——dimension = `allCategories.filter(c => c.type === 'dimension' && c.parent_id === groupId)`，children = 按 dimension.id 归组的 L3（`allCategories.filter(c => c.parent_id === dim.id)`）。挂到 context value 导出。

**2. OrderPage.jsx 筛选 Sheet 重构**：
- 删除 selectedRegion/selectedCuisine state（L54-55）、filteredCuisines 级联（L316-317）、面板中种类/菜系 Chip 区块（L502-533）。
- selectedFilters 键结构变更：以**维度节点 id** 为键、值为 L3 id 数组（selectedFilters[dimId] = [L3id...]）。
- 面板结构（D-02）：
  - 全量态（activeGroupId === null）：仅渲染分组区块——「全部」Chip + 主食/零食/饮品 Chips（增量 2 的分组区块保留，位于面板最前），无任何标签区块；
  - 分组态：分组区块保留 + 下方渲染 `getGroupTree(activeGroupId)` 各维度分区——维度名 section label（ getTypeMeta 不再按 type 取名，直接用 dimension.name）+ 该维度 children L3 Chips 多选（selected={selectedFilters[dim.id]?.includes(cat.id)}）。
- buildParams：删除 selectedRegion/selectedCuisine 两行（L91-92）与 filterTypes 循环，改为 `const tagIds = Object.values(selectedFilters).flat(); if (tagIds.length) params.category_ids = tagIds;`；groups 行保留；依赖数组中 filterTypes → selectedFilters（键结构变化，依赖项本身不变）。
- applyGroupSelection 清空 selectedFilters 逻辑语义不变（清空对象即可），入口页/返回/分组 Chip 行为零变化。

**3. GuestOrderPage.jsx 同构改造**：
- typeLabels 增加 `dimension: '维度'`；数据源 categories（GET /api/categories 分页拉取）迁移后自然包含 dimension 节点，无需改拉取逻辑。
- 面板结构与 OrderPage 一致：全量态仅分组区块（内联 typeLabels.group），分组态按维度分区（从本页 categories 派生树：dimensions = categories.filter(type==='dimension' && parent_id===activeGroupId)，children 按 parent_id 归组；若 CategoriesContext 在访客页可用则优先复用 getGroupTree，否则内联派生，与该页现有自足架构一致）。
- 客户端过滤（L175 dishCatIds 处）：selectedSet = new Set(Object.values(selectedFilters).flat())；过滤条件改为 dishCatIds 与 selectedSet 有交集即保留（与服务端 category_ids IN 的任一命中语义对齐）；删除旧 region/cuisine 过滤分支。
- 入口页/返回控件/applyGroupSelection 等增量 1-2 产物行为不变。

**4. client.js getDishes 白名单**：补一行 `if (params.category_ids) params.category_ids.forEach(v => qs.append('category_ids', v));`（镜像 L93 groups 模式；regions/cuisines 两行保留与否——服务端已删参数，前端已无发送方，可一并清理，保留亦无害，执行者按最小 diff 处理）。
  </action>
  <verify>
    <automated>cd frontend &amp;&amp; npm run build &amp;&amp; ! grep -n "selectedRegion\|selectedCuisine" src/pages/OrderPage.jsx src/pages/GuestOrderPage.jsx &amp;&amp; grep -c "category_ids" src/pages/OrderPage.jsx src/api/client.js &amp;&amp; grep -c "getGroupTree" src/contexts/CategoriesContext.jsx | grep -qx "2"</automated>
  </verify>
  <done>build 通过；两页无 selectedRegion/selectedCuisine 残留；全量态筛选面板仅分组选择区、分组态按维度分区多选；buildParams 发送 category_ids 且 client.js 正确序列化（groups 保留）；分组切换清空标签筛选行为不变；访客页客户端过滤与新语义一致</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| client→API | category_ids/groups 查询参数（访客与登录用户均可触达 /api/dishes 家族） |
| admin→分类 CRUD | 管理端分类创建/修改可指定任意 parent_id/type |
| seed/迁移→dev 库 | 启动钩子对现有 dev 数据库自动执行迁移 |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-EE9-01 | Tampering | category_ids/groups 查询参数 | mitigate | `[int(x) for x in param.split(",") if x]` 强 int 化 → SQLAlchemy 参数化 `in_()`，无字符串拼 SQL（延续增量 1 模式） |
| T-EE9-02 | Tampering | 分类 CRUD parent_id/type 伪造 | mitigate | category_service 守卫：group 不可增改删、ingredient 下禁建子级、dimension/L3 的 parent 类型强校验（ValueError→400） |
| T-EE9-03 | Data loss | 迁移误删/重复插入 dev 库数据 | mitigate | 迁移幂等（无活跃存量行即跳过 + 副本按 type/name/parent_id 查重 + 关联按 dish_id+category_id 查重）；存量行软删（is_active=False）而非硬删，误操作可人工恢复 |
| T-EE9-04 | Information disclosure | 迁移后标签数据暴露面变化 | accept | 副本仅为同一标签的视图组织，无新增数据暴露面 |
</threat_model>

<verification>
1. `cd backend && uv run pytest tests/test_dish_group_filter.py tests/test_category_tree_migration.py tests/test_group_category_guard.py tests/test_initial_data.py -q` 全绿
2. `cd frontend && npm run build` 通过（lint 全量基线为红 ≥90 既有错误，按既定以 build 为准）
3. dev 服务自动重启两次：首次日志含迁移统计输出，第二次含「跳过」类幂等输出
4. 手动冒烟（留 UAT）：/admin/categories 四 tab 三级管理；菜品表单未选分组无法保存；点菜页全量态面板仅分组区、分组态维度分区筛选生效；菜品详情按维度分组展示标签
</verification>

<success_criteria>
- 三级树数据模型落地：4 L1（系统预定）+ 10 L2 维度 + L3 标签挂维度节点，存量标签按 D-01 自动复制迁移且幂等
- 后端筛选统一为 category_ids（无 type 检查）+ groups 保留，主查询与 count 镜像一致
- 管理端（AdminCategoriesPage）三级管理 + 守卫（group 不可动 / ingredient 无子级 / 有子级维度禁删）
- 菜品表单分组必选（D-03），存量无分组菜品强制补选
- 点菜端全量模式仅分组选择区（D-02），分组态按维度分区筛选，双端（登录/访客）一致
- 菜品详情按维度分组展示（消费 parent_name）并显示分组归属
</success_criteria>

<output>
完成后更新 .planning/quick/261211-ee9-mobile-fix-menu-groups/261211-ee9-SUMMARY.md 追加「增量 4」小节（改动、提交、验证结果、偏差）
</output>
