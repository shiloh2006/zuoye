#!/bin/bash
# ClassFlow 局域网服务器 · macOS 双击启动
# 教师端双击本文件即可把这台电脑变成服务器，同学连同一 WiFi 访问。

cd "$(dirname "$0")" || exit 1

echo "============================================================"
echo "  ClassFlow 课堂互动 · 教师端服务器"
echo "============================================================"
echo ""

# 检查 node 是否安装
if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先安装：https://nodejs.org/"
  echo "安装后重新双击本文件即可。"
  read -r -p "按回车关闭..."
  exit 1
fi

# 若首次运行 macOS 弹出"是否允许传入网络连接"，请点「允许」。
echo "启动中……若系统弹出「是否允许传入网络连接」请点「允许」。"
echo ""

node server.js

echo ""
echo "服务器已停止。"
read -r -p "按回车关闭窗口..."
