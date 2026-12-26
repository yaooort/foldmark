# <img src="./public/mark.svg" width="36" height="36" alt=""> 叠页 Foldmark

**简体中文** · [English](./README.en.md)　|　[用 Codex 自动部署](#用-codex-自动部署) · [本机试用](#本机试用) · [部署云端协作](#部署云端协作) · [从 Notion 迁移](#从-notion-迁移) · [安全与隐私](#安全与隐私) · [备份与恢复](#备份与恢复)

**叠页是一款可免费部署的私人或团队笔记网站，开源软件永久免费。** 个人可以在浏览器里整理多级 Markdown 笔记，团队可以实时合写同一页，按页决定谁能看、谁能改。无需购买服务器，在 Cloudflare 免费额度内就能长期运行，还可将加密备份自动归档到独立的 GitHub 私有仓库。

![叠页工作区，左侧展开多级页面，右侧是带山湖封面、集合提示和待办清单的松湖周末露营计划](./docs/screenshots/workspace-zh.jpg)

*截图来自虚构的「林间俱乐部」示例空间。打开「松湖周末露营计划」，就能从清单跳到行程和装备子页。*

> 这个仓库只发布应用源码、示例和文档。请把个人笔记、导出包、私钥、登录码、恢复码和部署凭据留在仓库之外。Fork 项目不会获得任何现有工作空间的访问权。

## 为什么做叠页

起因是 Notion 开始收费了。我们平时只有两到五个人写文档，大多各写各的，开会时偶尔一起改同一页。我们想保留熟悉的页面树和块编辑体验，也想把已有的 Markdown、截图和附件一起带走。团队没有常驻服务器，也不想为一个笔记本维护一套数据库。

叠页从这些日常需求出发。比如，开会时大家能一起勾选「上线清单」，外部协作者只读「发布说明」，放在清单下面的「预算」仍然保密。三篇文档可以放在同一棵树上，各自有自己的密钥和访问名单。需要换工具时，随时可以导出 Markdown 和附件。

| 你想做的事 | 叠页的做法 |
| --- | --- |
| 先试写几页 | 浏览器本机加密保存，无需账号或云端凭据 |
| 整理资料 | 嵌套页面、拖动排序、搜索、收藏、目录和本机历史 |
| 和同事一起写 | 多人光标、实时编辑、断线后本机保存，重连后同步 |
| 只分享一篇 | 一次性邀请、设备指纹核对、逐页查看或编辑权限 |
| 不维护服务器 | Cloudflare Worker 提供网页和协作服务，可选 GitHub 私有仓库归档 |

## 用 Codex 自动部署

在自己的电脑上打开能操作**终端和浏览器**的 Codex，复制下面整段发给它，无需替换参数。首次部署只需一个 Cloudflare 账户。你负责登录、授权和保管恢复码，Codex 负责安装、发布和验证。

```text
请直接操作本机终端和浏览器，把叠页 Foldmark 部署到我的 Cloudflare 免费账户。
我要一个全新的私人或团队笔记网站，使用管理员登录码、邀请制和逐页加密。
请实际执行并验证上线。遇到登录、验证码、授权或条款确认时让我接手，完成后继续。
凭据只交给所需工具处理，不要查看、回显、截图、提交到 Git 或让我发到聊天。

1. 检查 Git、Node.js 22.19+ 和 npm，缺少时帮我安装，保留已有开发环境。
   在本机新建独立、长期保留的目录，
   克隆 https://github.com/yaooort/foldmark.git 的 main 分支。
   先读 README.md 的「部署云端协作」、wrangler.jsonc 和 scripts/init.mjs。
   执行 npm ci、npm test 和 npm run build，通过后再发布。
2. 用 npx wrangler whoami 核对账户。未登录就运行 npx wrangler login，
   打开浏览器让我授权，再核对账户。如果有多个账户请让我选。
   使用已有的 workers.dev 子域名，尚未开通就帮我在控制台设置。
   在控制台确认 Worker 名称 foldmark 可用。若重名，加随机后缀并再次核对，
   只修改本地 wrangler.jsonc 的 name，保留 SQLite Durable Objects 配置。
   不覆盖已有站点，不更改已有域名，不开通付费服务。
3. 确认 .local/ 已被 Git 忽略。只为新站运行一次 npm run init:team，然后执行
   npx wrangler deploy --secrets-file .local/deploy.json
   失败时先检查远端状态，排查原因后用本次目录和原配置重试，绝不重新生成或覆盖密钥。
4. 打开实际部署的 HTTPS 地址，确认显示邀请制登录页。用不带 Cookie 的请求验证
   /api/session 返回 mode=cloud、inviteOnly=true、user=null，/api/pages 返回 401。
5. 告诉我 .local/管理员登录码.txt 的本机完整路径，让我在日常使用的非无痕浏览器中输入登录码。
   引导我点击「创建加密团队空间」，确认「已同步」。不要把临时浏览器设为首台管理员设备。
   让我独自打开「共享 → 团队与设备 → 显示恢复码」，离线保存并隐藏后再继续。

最后给我站点链接、项目目录、验证结果和待办事项，分别说明网站是否上线、加密空间是否建好。
提醒我将 .local/ 下的两个文件与恢复码分开安全保管。
```

如需同时启用两项可选服务，可在末尾加一句「请按 README.md 中的可选配置说明，帮我新建独立的 GitHub 私有数据仓库，配置加密归档和 Google 管理员登录。由我在本机配置页输入凭据，完成后验证登录和首次归档。」

## 本机试用

需要 Git、Node.js 22.19+ 和 npm。使用支持 Web Crypto 和 IndexedDB 的现代浏览器。

**界面语言**默认跟随浏览器。浏览器首选语言为中文时显示简体中文，其他语言显示英文。在登录页的地球图标旁或「工作空间设置 → 界面语言」中选择「简体中文」「English」或「跟随浏览器」。切换立即生效，仅在当前浏览器记住选择。已有笔记和工作空间名称保持原样。

```sh
git clone https://github.com/yaooort/foldmark.git
cd foldmark
npm ci
npm run dev
```

打开终端显示的本机地址。输入 `/` 选择标题、待办、表格或代码块，选中文字调整格式。把图片拖到正文会按落点插入，拖到标题或空白处会追加到文末。也可以粘贴截图或点「插入图片」。支持 PNG、JPEG、WebP、GIF、AVIF，其他文件可作为附件，每批合计最多 4 MiB。

**本机空间只保存在当前站点的浏览器配置文件中。** 清除站点数据、换域名或换浏览器前，用「… → 导出全部 Markdown」备份。导出的 ZIP 是明文。创建团队空间不会自动上传本机笔记。

在「工作空间设置」中打开「深色模式」。下图的「两日行程」是露营计划的子页，可以直接在表格里修改时间、地点和安排。

![深色模式下的两日行程，顶部显示父子页面路径，正文包含四个行程节点和一条摄影提示](./docs/screenshots/itinerary-zh.jpg)

## 部署云端协作

一个部署对应一个团队。先按上面的步骤克隆项目、安装依赖，再从项目根目录执行下面的命令。只想协作时，准备一个支持 SQLite Durable Objects 的 Cloudflare 账户即可。GitHub 归档和第三方登录都可以稍后添加。

### 1. 首次部署

检查 [wrangler.jsonc](./wrangler.jsonc) 中的 `name`，默认是 `foldmark`。同一账户已有同名 Worker 时，请为新团队选一个未使用的名称。保留 `WORKSPACE` 绑定和 SQLite 迁移配置。

```sh
npx wrangler login
npx wrangler whoami
npm run init:team
npm run build
npx wrangler deploy --secrets-file .local/deploy.json
```

- 确认 `whoami` 显示预期账户。仅在**创建新团队**时运行一次 `init:team`。如需 GitHub 管理员登录，把该行换成 `npm run init:team -- 12345678`，用自己的 GitHub 数字用户 ID 替换示例。
- [初始化脚本](./scripts/init.mjs) 在 `.local/管理员登录码.txt` 生成随机登录码，在 `.local/deploy.json` 保存 `OWNER_ID`、`SESSION_SECRET` 和登录码摘要 `ADMIN_HASH`。目录已加入 Git 忽略列表。把两份文件放入安全存储，不要上传到任何仓库。脚本拒绝覆盖已有文件。
- 打开 Wrangler 输出的 HTTPS 地址，用管理员登录码登录，选择「创建加密团队空间」。在「共享 → 团队与设备 → 显示恢复码」**离线保存恢复码**，建议另外授权一台受信任的管理员设备。登录码验证身份，恢复码解密备份，两者不能互相替代。

**免费部署的条件**

本版本按 [MIT 协议](./LICENSE) 开源，永久免费，没有试用期限、订阅费或按成员收费。本机模式无需云服务。在线部署可以使用 [Cloudflare Workers 免费计划](https://developers.cloudflare.com/workers/platform/pricing/)和 [SQLite 版 Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)，通过自带的 `workers.dev` 地址访问。需要异地归档时，可另建 [GitHub Free 私有仓库](https://docs.github.com/en/get-started/learning-about-github/githubs-plans)。

在各平台免费额度内，托管和归档费用可以长期为零。第三方套餐和价格可能调整。超额后部分操作可能暂停，直至额度重置或你选择付费升级。

### 2. 邀请同事并分享一页

1. 管理员打开「共享 → 团队与设备」，填写昵称，私下发送邀请链接。链接 24 小时内有效，只能使用一次，绑定一台成员设备。尚未登记设备的邀请可以取消。
2. 成员接受邀请后，双方通过可信渠道核对**完整设备指纹**。管理员批准设备并决定是否允许新建页面，成员点「检查授权」。新成员此时看不到已有文档。
3. 管理员打开要分享的页面，在「共享 → 页面权限」中为成员选择「不可访问」「可查看」或「可编辑」，点「保存权限」。复制页面链接本身不会授权。
4. 用两个独立的浏览器配置文件试写一页。检查同页编辑能同步，再把成员调整为只读，确认其仍能阅读、无法修改，未分享的子页仍不可见。

在露营计划的示例中，松果可以编辑，白鹭只能查看，云杉无法访问。昵称下方的短指纹均来自临时测试设备。

![松湖周末露营计划的页面权限面板，三位示例成员分别设为可编辑、可查看和不可访问](./docs/screenshots/permissions-zh.jpg)

成员更换设备、退出或 30 天会话到期后需要重新邀请、核对设备并逐页授权。同名身份不会继承访问权。请在「团队与设备」中移除不再使用的设备。

### 3. 可选的私有归档与管理员登录

准备一个**独立、已初始化的私有数据仓库**，例如创建时添加一个 README。给 Worker 的[细粒度 GitHub 令牌](https://github.com/settings/personal-access-tokens/new)只选择该仓库，授予 [Contents 读写权限](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)，记录到期日。公开的源码仓库与私有数据仓库必须分开。

```sh
npm run connect -- owner/private-data https://foldmark.example.workers.dev
```

替换仓库名和站点地址，地址不带路径或结尾斜杠。打开终端输出的 `127.0.0.1` 地址。可单独配置归档或 Google 登录。[本机配置工具](./scripts/connect.mjs)通过 Wrangler 写入 [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)，一小时后自动关闭。只在可信设备运行，不要转发端口。也可以用 `npx wrangler secret put 变量名` 逐项输入。

| 可选功能 | Worker Secrets | 配置要点 |
| --- | --- | --- |
| 自动归档 | `DATA_REPO`、`REPO_TOKEN` | 仓库名格式为 `owner/name`。无需 GitHub 登录或 GitHub Actions |
| Google 管理员登录 | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_OWNER_EMAIL` | 在 [Google Auth Platform](https://console.cloud.google.com/auth/clients) 创建 Web 客户端，回调为 `https://你的域名/api/google/callback`。仅请求 `openid email`，仅接受已验证且匹配指定 Gmail 的账户 |
| GitHub 管理员登录 | `OAUTH_ID`、`OAUTH_SECRET` | 手动设置 [GitHub OAuth App](https://github.com/settings/developers)，回调为 `https://你的域名/api/callback`。数字用户 ID 必须匹配 `OWNER_ID`，登录不请求仓库权限 |

第三方登录只供管理员使用。创建团队后，新管理员设备也需要已有管理员设备批准。团队成员始终通过邀请加入。

### 4. 更新已有部署

备份后，在原项目目录更新代码、运行 `npm ci` 和 `npm run deploy`。保留原 Cloudflare 账户、Worker 名称、站点域名及 Secrets，跳过 `init:team`。

从早期整库加密版本升级时，先让所有设备同步，保存旧恢复码。首次用已授权管理员浏览器联网打开新版时，浏览器逐页重建加密快照。迁移后的旧文档仅管理员可见。请重新保存新版恢复码，核对层级、附件和归档，再逐页授权。保留旧码以读取旧版归档。

## 从 Notion 迁移

在 Notion [导出页面或工作空间](https://www.notion.com/help/export-your-content)，选择 **Markdown & CSV**，包含子页面、图片和附件。保留原 ZIP，在叠页目标空间点「导入文档」，直接拖入 ZIP。浏览器本地解析，不需要向叠页授权 Notion 账号。也可以导入单独的 `.md`、`.markdown` 或 `.csv` 文件。

- 先挑一个含图片、表格和子页的目录试迁。导入器按路径和 Notion 页面 ID 尽量还原层级、内部链接及本地附件，支持外层 ZIP 中的 Export 或 Part 分卷。多页会放进新目录，重复导入会产生副本。
- CSV 转为可编辑表格。数据库视图、公式、关联、评论、历史、权限和部分复杂块无法等价迁移。外部图片默认不加载。按导入提示抽查内容，再分批迁移，最后逐页分享。
- 压缩包和解压后内容各限 96 MiB，最多 5,000 个文件。单页限 3 MiB，单个附件限 4 MiB。团队空间每批导入的内部数据压缩后限 4.8 MB，超出时按父页拆分。

## 安全与隐私

| 位置 | 处理的数据 |
| --- | --- |
| 受信任的浏览器 | Vue 和 Tiptap 显示明文。Yjs 合并协作修改。IndexedDB 存放加密文档、本机历史、设备密钥和部分偏好设置 |
| Cloudflare Worker 与 SQLite Durable Object | 核验身份与权限，按页面转发 WebSocket 消息，持久保存密文更新。服务可见账号、设备公钥、页面与版本标识、访问名单、IP、时间和流量大小等元数据 |
| 可选的 GitHub 私有仓库 | 保存 `.enc` 文件，包含密文、封装后的密钥、版本标识和更新序号。团队实时协作由 Cloudflare 处理 |

### 谁能读写

- **管理员能读取团队全部文档。** 新建、复制和导入的页面默认只有管理员和创建者能访问。子页不继承父页权限，移动页面也不会改变授权。只获准查看子页的成员会在顶层看到它。
- **可查看**允许阅读、复制和导出。**可编辑**还允许改标题、正文、移动页面和放入回收站。只有管理员能调整访问名单。分享前检查正文里的链接文字、引用和附件，它们会随本页一起分享。
- 每个团队页面有独立的 Y.Doc 和随机 AES-256-GCM 密钥。标题、层级、正文、附件与光标信息在浏览器加密。加密时的附加认证数据区分用途、工作空间密钥版本、页面 ID 和页面密钥版本。
- 浏览器用获准设备的 RSA-OAEP 公钥（3072 位，SHA-256）封装页面密钥。每页另有一份用管理员恢复公钥封装的密钥。恢复私钥本身经过加密，普通成员不会收到整库恢复密钥。服务端按设备、角色和页面版本限制读取、写入和实时消息。
- 保存新权限时，浏览器用新页面密钥重新加密当前内容和仍在引用的附件。移除成员设备时重建受影响的页面，移除管理员设备时更换整库恢复密钥和所有页面密钥。换钥前先让协作者同步，旧密钥版本的离线改动无法自动合并。

### 加密的边界

端到端加密依赖你信任的网页代码、部署者、浏览器和设备。被篡改的前端或失陷的设备可能读取明文。退出登录不会抹掉浏览器缓存，撤权也无法收回已下载的副本、旧密钥或截图。避免在公用浏览器使用。本项目尚未经过独立安全审计。

可查阅[加密实现](./src/core/crypto.ts)、[逐页密钥和恢复](./src/core/library.ts)、[设备认证](./worker/auth.ts)与[服务端页面授权](./worker/pages.ts)。

## 备份与恢复

**「已同步」表示更新已送达 Cloudflare。GitHub 备份请另外看「上次归档」。** 同页修改通过 WebSocket 实时同步，有待提交的更新通常每 10 秒批量持久化。配置 GitHub 后，写入会安排约 10 分钟后的归档。Worker 每次写入前确认仓库仍为私有。失败时保留待归档数据并重试。

1. 用示例页试写，打开「共享 → 团队与设备」，点「立即归档」或等待自动归档后刷新状态。核对时间以及数据仓库中的 `foldmark/<密钥版本>/*.enc`。归档按批次保存，保留完整目录，单独一个最新文件通常不够。
2. 从 GitHub 下载**整个私有数据仓库的 ZIP**。在独立、受信任的本机空间选择「导入文档 → 从加密 GitHub 归档恢复」，输入对应版本的恢复码，选中 ZIP。浏览器解密后导入 Markdown 和附件副本。检查标题、子页和图片能否打开。
3. 恢复不会覆盖原空间，也不还原回收站、历史和设备权限。恢复仍受导入体积限制。若全部管理员设备丢失，准备一个新部署，从备份恢复内容后重新邀请成员。

> **恢复码可以解密对应版本的整个团队归档。** 请与仓库分开离线保管，切勿贴进工单、聊天或笔记。更换整库密钥后保存新码，同时保留旧码。若授权管理员设备和恢复码都丢失，服务端无法代为解密。

### 容量与协作限制

SQLite 更新日志和 GitHub 归档会持续增长。单页加密快照或一次更新最多 700 万个 Base64 字符。整库换钥请求约限 31 MB，批量移除成员授权的请求约限 32 MB。大附件可能导致分享或撤权失败。遇到上限时，请确认实际授权状态，先备份，再拆分页面或迁移到较小的独立空间。

本机历史每页最多保留 20 份 Markdown 快照。多人同时改标题只会留下一个合并结果。修改 Markdown 源码和恢复历史会整体替换正文，操作前请与协作者协调。

## 开发与许可

```sh
npm test
npm run build
npm run preview
```

`npm test` 使用 Vitest、Web Crypto、fake-indexeddb 和 Miniflare，在本机验证同步、权限、迁移、插图及恢复，模拟外部 OAuth 和 GitHub 请求。`npm run build` 包含前端和 Worker 类型检查。`npm run preview` 本机运行 Worker 并提供构建产物。生产构建会缓存应用外壳，开发服务器不安装离线缓存。

代码采用 [MIT 许可证](./LICENSE)。欢迎提交使用示例、复现步骤和改进建议。请用虚构数据复现问题，勿公开邀请链接、凭据、真实笔记或恢复码。
