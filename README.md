# 叠页 Foldmark

面向小团队的 Markdown 知识库。一个 Cloudflare Worker 对应一个团队。可以单独使用本机空间，也可以在团队空间共同编辑同一页。代码采用 MIT 许可，源码和加密数据使用两个独立仓库。

## 开始使用

1. 用常用浏览器访问你的站点。首次使用管理员登录码或已绑定的管理员 Google 账号登录，选择「创建加密团队空间」。新空间只包含示例页，本机笔记不会自动上传。
2. 进入「共享」并保存**恢复码**。建议同时授权第二台受信任的管理员设备。登录码用于验证身份，恢复码用于离线解密备份，两者用途不同。
3. 团队仅限邀请加入。管理员在「共享」中输入成员昵称，生成并私下发送邀请链接。每条链接有效 24 小时，仅能使用一次，限一台设备。未登记设备前可在「共享」中取消邀请。换设备、退出或成员登录超过 30 天时，需重新邀请并核对新指纹。重名不会继承旧权限。
4. 成员登录后，在可信渠道与管理员核对完整设备指纹。管理员刷新设备列表，核对账号和指纹，再授予编辑或只读权限。成员点「检查授权」。授权覆盖整个团队空间。
5. 在不同设备上打开同一页，编辑文字或勾选清单。左侧拖动页面可调整层级，也可以在「… → 移动到」中选择目标。输入 `/` 插入块，选中文字调整格式。右上角的「…」可以打开 Markdown 源码、查看本机历史或导出。
6. 先试导入几页，确认同步状态和 GitHub 归档，再迁移主要知识库。右上角的同步状态与 GitHub 归档是两项独立信息。

> 每次更换工作空间密钥后，都要重新离线保存恢复码。切勿把它放在数据仓库、团队文档、配置表单或聊天中。

## 从 Notion 导入

在 Notion 中[导出页面或工作空间](https://www.notion.com/zh-cn/help/export-your-content)，选 **Markdown 和 CSV**，包含子页面和文件。保留原 ZIP 与备份。在叠页的目标空间选择「导入文档」，选择或拖入 ZIP 后自动解析，也支持单个 `.md`、`.markdown`、`.csv` 文件。无需授权叠页访问 Notion。

- 在浏览器内解析。按路径与 Notion 页面 ID 还原多级页面、常见内部链接、图片和附件。支持外层 ZIP 中的 Export 或 Part 分卷。多个页面放入新目录，重复导入会创建副本。
- CSV 转成可编辑表格。数据库视图、公式、关联、权限、评论、历史版本以及部分复杂块无法等价复原。外部图片默认不加载。导入后查看提示并抽查链接、中文标题、附件和代码块。
- 压缩包和解压内容分别限制在约 96 MiB，最多 5000 个文件，单页 3 MiB，单个附件 4 MiB。团队空间每次导入的内部数据压缩后上限为 4.8 MB。大库请按父页拆分。
- 「… → 导出全部 Markdown」生成可读的 ZIP 包，包含有效页面和所引用的附件，不包含回收站、权限和历史。**导出文件是明文**，请妥善保管。Markdown 源码编辑会转换整个页面，不保证与原始文件逐字节相同。

## 本机开发

需要 Node.js 22.19+ 和 npm。使用本机模式无需 Cloudflare 或 GitHub 凭据。

```sh
npm ci
npm run dev
```

```sh
npm run build
npm test
npm run preview
```

`npm run build` 包含前端和 Worker 类型检查。`npm test` 使用 Vitest、Web Crypto、fake-indexeddb 和 Miniflare。集成测试运行真实的 Worker、SQLite 和 WebSocket，外部 Google、GitHub 请求由本机模拟。生产构建由 Worker 提供静态资源并缓存应用外壳。开发版不安装离线缓存。

## 部署云端协作

首次部署先核对 Wrangler 的目标账号以及 [wrangler.jsonc](./wrangler.jsonc) 中的 Worker 名称。避免覆盖同名服务。默认域名格式为 `<Worker 名>.<账户子域名>.workers.dev`。需要支持 SQLite Durable Objects 的账户。不要把个人笔记、登录码、令牌或恢复码提交到任何仓库。

```sh
npm ci
npx wrangler login
npx wrangler whoami
npm run init:team
npm run build
npx wrangler deploy --secrets-file .local/deploy.json
```

- 仅在**首次部署新团队**时执行 `init:team`。若希望 GitHub 账号也能管理团队，首次运行可改为 `npm run init:team -- 你的GitHub数字用户ID`。初始化脚本会拒绝覆盖原文件。
- 管理员登录码保存在本机 `.local/管理员登录码.txt`。部署文件含登录码摘要、随机会话签名密钥和管理员 ID，不含文档加密密钥。请保存到个人安全存储。`.local/` 已加入 Git 忽略列表。
- 后续更新运行 `npm run deploy`。页面静态资源可由访客下载，团队内容通过登录与设备授权两道检查。登录页的本机模式始终与团队数据隔离。
- 配额和费用取决于账户计划、并发、消息量、存储与其他服务用量。查看 [Workers 定价](https://developers.cloudflare.com/workers/platform/pricing/) 和 [Durable Objects 计费](https://developers.cloudflare.com/durable-objects/platform/pricing/)。本项目不会自动购买任何服务。

### 连接 GitHub 和 Google

先创建单独的私有数据仓库，初始化默认分支，例如仅含 README。已部署且 Wrangler 已登录时，可运行下列命令。将两个参数换成自己的仓库与站点地址，不要附加路径或尾部斜杠。

```sh
npm run connect -- owner/private-data https://foldmark.example.workers.dev
```

打开终端输出的本机回环地址。表单只监听 127.0.0.1，运行一小时后自动关闭，两个服务可独立配置。请在可信个人设备上使用，不要将这个端口转发出去。脚本通过 Wrangler 标准输入写入 Cloudflare Secrets，未将第三方令牌写入项目文件。也可逐项运行 `npx wrangler secret put 变量名`。

| 服务 | Worker Secrets | 设置 |
| --- | --- | --- |
| 管理员与邀请 | `OWNER_ID`、`SESSION_SECRET`、`ADMIN_HASH` | 初始化脚本生成。管理员登录码为随机 256 位值，Worker 保存 SHA-256 摘要。邀请链接使用单独用途的签名。 |
| GitHub 加密归档 | `DATA_REPO`、`REPO_TOKEN` | 仓库格式为 `owner/name`。创建[细粒度令牌](https://github.com/settings/personal-access-tokens/new)，仅选数据仓库，授予 Contents 读写，记录到期时间。不要使用本机 gh CLI 登录令牌。 |
| Google 登录 | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | 在 [Google Auth Platform](https://console.cloud.google.com/auth/clients) 创建 Web 应用，回调为 `https://你的域名/api/google/callback`。仅请求 openid 和 email。 |
| 管理员 Gmail | `GOOGLE_OWNER_EMAIL` | 启用 Google 登录时必填。只允许 Google 已验证且与此地址精确匹配的管理员 Gmail。其他账号不会获得会话或登记设备。 |
| 可选 GitHub 登录 | `OAUTH_ID`、`OAUTH_SECRET` | [GitHub OAuth App](https://github.com/settings/developers) 回调地址为 `https://你的域名/api/callback`。不申请仓库权限。账号数字 ID 必须匹配 OWNER_ID 才能成为管理员。 |

第三方登录仅允许管理员本人使用，GitHub 自动归档无需启用 GitHub 登录。建库后的新管理员设备也需已有管理员设备授权。成员邀请只允许登记一台待审批设备。拒绝或移除设备后，原邀请和会话都不能再次申请。旧版未使用的邀请需重新签发。请核对完整指纹，不要仅凭显示名称授权。

### 验证归档和恢复

1. 建库时的示例页已触发首次定时归档。待约 10 分钟后打开「共享」或点设备授权旁的刷新按钮，核对「上次归档」时间。已有空间可在编辑后做同样检查。「立即归档」可单独验证手动写入。Worker 每次写入前会向 GitHub 确认数据仓库仍然私有。
2. 在数据仓库确认出现 `foldmark/<密钥版本>/*.enc`。这是密文增量，必须保留完整历史文件。自动归档在写入后约 10 分钟触发，积压时分批发送。失败后保留队列并重试，错误显示在共享面板。无需 GitHub Actions。
3. 下载整个数据仓库的 ZIP，在独立的本机空间打开「导入文档 → 从加密 GitHub 归档恢复」，输入匹配的恢复码并选择 ZIP。浏览器解密后以 Markdown 副本导入，核对页面和附件。恢复不会覆盖原空间，也不会还原设备权限。恢复 ZIP 同样受导入体积限制。
4. 管理员设备全部丢失时，即使重新登录也不能自行解密原空间。需要另建空间并用之前离线保管的恢复码和仓库 ZIP 导入。若恢复码和已授权设备全部丢失，服务端没有代为找回文档的密钥。

## 隐私、架构与边界

- Vue 3、Tiptap 与 Yjs 在浏览器处理文档，标题、正文、树结构、附件和协作光标均先在浏览器通过 Web Crypto AES-256-GCM 加密。随机 IV，认证信息区分数据用途和密钥版本。每台设备生成 RSA-OAEP 密钥对，管理员确认指纹后用公钥封装工作空间密钥。
- 本机缓存使用 IndexedDB。浏览器配置文件同时保管设备密钥，退出登录不会擦除已下载的离线副本。不要在共享浏览器中使用。端到端加密仍需信任网页代码来源、浏览器、设备及已授权成员。服务能观察账号、设备公钥、角色、时间、流量大小和 IP 等元数据。本版本没有经过独立安全审计。
- Worker 处理身份与权限。一个 SQLite Durable Object 转发在线协作消息、缓存持久更新，并批量推送密文至 GitHub。约每 250 毫秒保存本机增量，同页编辑时发送实时变更。光标更新合并后发送，持久更新正常情况下每 10 秒提交。离线修改保存在本机，重连后合并。团队状态「已同步」表示已送达 Cloudflare，GitHub 归档看「共享」中的时间。
- 当前 SQLite 会保留密文日志，GitHub 也会累积归档。定期查看用量。单次提交和移除设备时的完整密钥轮换快照上限为 700 万个 Base64 字符。大型附件会显著缩小可用空间。超过上限时操作会报错，移除不会生效，需要先备份并迁移至拆分后的新空间。
- 移除已授权设备会更换密钥。此前已下载的数据、旧密钥和历史归档无法从对方设备收回。操作前让成员完成同步，操作后刷新并重新保存恢复码。只读权限由服务端执行，授权成员仍能复制或导出已解密内容。
- 本机历史最多记录每页 20 个 Markdown 版本。多人同时修改标题时仅保留合并后的一个标题。源码编辑和恢复历史会整体替换正文，操作前先协调同页编辑者。

## 许可

[MIT](./LICENSE)。仓库是否公开由所有者单独控制。
