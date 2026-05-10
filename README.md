# BTC 4 小时预测手机 App 版

这是一个可添加到 iPhone 主屏幕的 PWA 手机 App。它不需要 App Store，也不需要电脑长期运行。

## 功能

- 查看 BTC 4 小时预测结果：看涨、看跌、区间波动。
- 查看预测依据：动量、趋势、RSI、成交量强度、区间位置。
- 选择回测时长：30、90、180、365、730 天。
- 查看回测结果：UP/DOWN 胜率、信号覆盖率、信号次数、FLAT 准确率、样本分布。

## 使用方式

1. 把 `mobile-app` 文件夹部署到一个 HTTPS 网站，例如 GitHub Pages、Cloudflare Pages、Vercel。
2. 用 iPhone Safari 打开这个网址。
3. 点 Safari 分享按钮。
4. 选择“添加到主屏幕”。
5. 从主屏幕打开后，它会像一个手机 App 一样运行。

## 重要限制

- iPhone 不能直接把网页源码编译成原生 App。真正的 iOS 原生 App 需要 Mac + Xcode。
- 行情接口可能受地区、网络或浏览器跨域限制影响。如果 Binance/OKX 无法访问，App 会给出错误提示。
- 这套规则是可回测的基线策略，不保证长期盈利。实盘前必须结合 Polymarket 赔率和真实成交流动性。
