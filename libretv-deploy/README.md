# LibreTV 部署

此目录使用 LibreTV v2.22.0 官方预构建包。安装时校验 SHA-256，并应用当前实例的免密码模式和搜索相关度排序。部署预置爱坤、360、光速、魔都和红牛点播接口。

需要 Node.js 18 或更高版本、Python 3、curl、tar 和 SHA-256 校验工具。在本目录运行：

```sh
sh install.sh
sh start.sh
```

打开 http://127.0.0.1:8899。需要在可信局域网访问时，运行 `LIBRETV_BIND=0.0.0.0 sh start.sh`。如需密码验证，在本地 `.env` 中设定 `LIBRETV_NO_PASSWORD=0` 和 `PASSWORD`。点播源也可在该文件中调整。

GitHub Pages 提供静态文件托管。搜索和播放代理由运行 `start.sh` 的 Node.js 主机提供。

[LibreTV v2.22.0 源码](https://github.com/LibreSpark/LibreTV/tree/v2.22.0) · [官方部署说明](https://libretv.is-an.org/wiki/Deployment.html)

本目录的 LibreTV 修改按上游 AGPL-3.0 许可提供。
