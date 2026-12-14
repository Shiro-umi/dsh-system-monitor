# 系统与会话监视

DeepSeek Harness 输入框底栏的六枚胶囊。Context、Tokens、Speed 和系统三项读数并排一行，点开是详情卡片。

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![platform](https://img.shields.io/badge/platform-macOS-black.svg)]()
[![dsh](https://img.shields.io/badge/dsh-%3E%3D0.2.0--rc.1-4f46e5.svg)]()

[English](README.md) · 中文

![底栏胶囊](docs/assets/dock.png)

## 六枚胶囊

| 胶囊 | 实时读数 | 卡片内容 |
| --- | --- | --- |
| Context | 5×3 微网格与占用百分比 | 20×5 方块矩阵，系统提示、工具定义、消息三段占比，缓存命中率 |
| Tokens | 原生会话累计用量，流式期间实时滚动 | 对齐原生 `tokenUsage` 的用量卡片：缓存命中、未缓存输入、缓存读取、缓存写入、输出、总计 |
| Speed | 当前模型吐字速度，流式期间显示实时估算 | 本会话视图含近 16 步柱状图与 2×2 指标；分模型视图含跨会话排行 |
| CPU | 用户加系统占用，带 36 秒柱状图 | 60 秒柱状图与峰值线，user、system 明细，前 5 个进程 |
| GPU | 设备利用率，带 36 秒柱状图 | 60 秒柱状图与峰值线，renderer、tiler 明细，前 5 个进程 |
| MEM | 已用与总量，带 36 秒柱状图 | 60 秒柱状图与峰值线，联动、压缩、图底三行，前 5 个进程 |

胶囊可以拖动换序，顺序记在 localStorage。

## 详情卡片

<p align="center">
  <img src="docs/assets/card-context.png" width="32%" alt="Context 卡片" />
  <img src="docs/assets/card-tokens.png" width="32%" alt="Tokens 卡片" />
  <img src="docs/assets/card-speed.png" width="32%" alt="Speed 卡片" />
</p>

<p align="center">
  <img src="docs/assets/card-cpu.png" width="32%" alt="CPU 卡片" />
  <img src="docs/assets/card-gpu.png" width="32%" alt="GPU 卡片" />
  <img src="docs/assets/card-memory.png" width="32%" alt="MEM 卡片" />
</p>

<p align="center">
  <img src="docs/assets/card-gpu.gif" width="34%" alt="GPU 卡片实时柱状图" />
</p>

<p align="center">
  <img src="docs/assets/demo.gif" alt="交替展开" />
</p>

同一时刻只展开一张，点外部区域收起。

## 安装

```bash
dsh plugin --profile web add github:Shiro-umi/dsh-system-monitor
```

或装发布包：

```bash
dsh plugin --profile web add https://github.com/Shiro-umi/dsh-system-monitor/releases/latest/download/dsh-system-monitor.tgz
```

本地开发用 link：

```bash
dsh plugin --profile web add link:/path/to/dsh-system-monitor
```

重启 DeepSeek Harness 生效。

依赖 macOS 与 clang（Xcode Command Line Tools）。首次启动自动把 `sampler.c` 编译到 `bin/sampler`，安装目录只读时改编译到系统临时目录。

## 采样口径

| 项 | 值 |
| --- | --- |
| 频率 | 每 200 毫秒一帧 |
| CPU | 逐核时间差，拆分 user 与 system |
| GPU | IOAccelerator 的 PerformanceStatistics |
| 内存 | vm_statistics64，口径同 `top` 的 PhysMem |
| 传输 | 宿主经 NDJSON 长流转发 |
| 停止 | 无订阅者 5 秒后采样器自退 |
| 兜底 | 父进程消失即退，不补发迟到帧 |

## 降级路径

| 情况 | 表现 |
| --- | --- |
| 缺 clang | 改用 `top`、`ioreg`、`sysctl` 拼帧，每秒一帧，胶囊旁显示 LOW |
| 非 macOS | 不启用原生采样器，退回 node:os 取 CPU 与内存 |
| 进程查询失败 | 卡片显示占位文案，指标照常刷新 |

## 覆盖的槽位

本插件占用底栏三个条目，覆盖自带的用量与活动指示，换上自己的六枚胶囊。

## 开发

```bash
npm run check
npm test
```

宿主入口在 `index.js`，实现模块在 `src/`。浏览器入口在 `client.js`，按职责加载同目录下的 `client.*.js` 同包分包。

`npm test` 校验清单文件、导出映射、客户端分包依赖、宿主路由、模型速度追踪、卡片宽度算式、图标几何和组件渲染冒烟。

## 许可

MIT

