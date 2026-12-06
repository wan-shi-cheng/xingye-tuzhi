---
title: '小程序开发笔记：2026 年，写小程序和两年前已经不是一回事'
description: '从原生开发到接入大模型：2026 小程序生态的真实变化、wx.cloud.extend.AI 实战代码、以及几个只有踩过才知道的坑。'
pubDate: '2026-11-24'
---

最近重新捡起小程序开发，发现一件事：如果还按两年前的思路写，做出来的东西已经不太对味了。

不是语法变了，而是小程序的**角色**变了。它不再只是"用户点开的一个应用"，正在变成"微信 AI 能直接调用的一项能力"。这个转变具体到代码层面，值得记一笔。

## 一、最大的变化：入口从"点击"变成"一句话"

2026 年 6 月 8 日，微信面向全量小程序开发者开放了 AI 生态接口。开发者可以在小程序管理后台主动授权接入，平台给了两种模式：

- **自动模式**：授权平台读取源码，自动分析页面结构，让微信 AI 能直接操作。几乎零开发成本。
- **开发模式**：自己按业务特性定制，通过评测审核后被调用。适合有复杂交易流程的场景。

两者不互斥，可以同时开。

这意味着什么？过去用户要完成一件事，得先在脑子里排好路线：打开哪个小程序、进哪一页、点哪个按钮。现在用户对微信 AI 说一句话，AI 自己去调能力。小程序的竞争力，从"功能做得好不好"转向了"AI 能不能读懂并调用你"。

我的判断很直接：**没接入 AI 可调用能力的小程序，会在未来的流量分发里慢慢失去可见度**。这不是危言耸听，是入口形态变化带来的必然结果。

## 二、技术底座：云开发成了默认答案

如果想在小程序里接入大模型，2026 年最省事的路是微信云开发（CloudBase），而不是自己搭服务器。

原因很实际：

- API Key 不用暴露在前端，由云开发平台托管；
- 不用配域名白名单，走云开发内部通道；
- 流式输出原生支持，不用自己处理 ArrayBuffer 和 SSE 解析；
- 免鉴权——不用自己维护登录态。

再叠上"AI 小程序成长计划"的扶持：通过 CloudBase 开发的小程序，大模型 Token 额度从 1 亿提到 10 亿，AI 生图额度从 1 万张提到 10 万张，模型也升级到了混元 Hy3 和 Hy Image 3.0。对个人开发者来说，这个额度基本等于"随便用"。

## 三、实战：三行代码接上大模型

准备工作有三项：小程序基础库 ≥ 3.15.1、开通云开发环境、在控制台 `AI → 生文模型` 里开启需要的模型。

第一步，在 `app.js` 初始化云开发环境：

```javascript
// app.js
App({
  onLaunch() {
    wx.cloud.init({
      env: '你的环境ID',
    });
  },
});
```

第二步，调用大模型。推荐流式输出——边生成边显示，体验比一次性返回好得多：

```javascript
// pages/chat/chat.js
const ai = wx.cloud.extend.AI;

Page({
  data: {
    messages: [],
    inputValue: '',
  },

  async sendMessage() {
    const { inputValue, messages } = this.data;
    if (!inputValue.trim()) return;

    const model = ai.createModel('cloudbase');
    const res = await model.streamText({
      data: {
        model: 'hy3', // 也支持 deepseek-v4-flash、glm、kimi 等
        messages: [{ role: 'user', content: inputValue }],
      },
    });

    let answer = '';
    this.setData({
      messages: [...messages, { role: 'user', content: inputValue }, { role: 'assistant', content: '' }],
      inputValue: '',
    });

    // 逐字接收，增量刷新界面
    for await (const chunk of res.textStream) {
      answer += chunk;
      this.setData({
        [`messages[${messages.length + 1}].content`]: answer,
      });
    }
  },
});
```

如果只是短文本、不需要打字机效果，`generateText()` 一次性返回更干脆：

```javascript
const model = wx.cloud.extend.AI.createModel('cloudbase');
const res = await model.generateText({
  model: 'hy3',
  messages: [{ role: 'user', content: '你好' }],
});
console.log(res.choices[0].message.content);
```

## 四、几个踩过才知道的坑

**1. 基础库版本卡着模型可用性。** 这条最容易踩：`wx.cloud.extend.AI` 从基础库 3.7.1 就有，但那个版本只能调免费的 `hunyuan-exp` 体验模型。要用 DeepSeek、混元 Hy3、GLM、Kimi 这些正式模型，基础库必须升到 **3.15.1 及以上**。别对着旧文档调试半天，发现是版本没到。

**2. 免费体验模型有并发上限。** `hunyuan-exp` 单个环境的并发上限是 5。个人玩具项目无所谓，但真要上线、用量起来之后，得算清楚 Token 成本，或者升级套餐。

**3. 模拟器和真机的流式行为不一样。** 功能在模拟器跑通不等于真机没问题，尤其是流式和 HTTP/2 相关的行为，真机上更容易复现问题。上线前一定要真机过一遍。

**4. 跨端框架该怎么选。** 如果要同时覆盖多个平台，Taro（React 语法）和 uni-app（Vue 语法）是主流。团队写 React 选 Taro，写 Vue 选 uni-app，别为了"哪个更好"纠结——两者都够用，跟着团队技术栈走最省事。

## 五、写在最后

小程序这两年的变化，本质上是 AI 把"人找服务"变成了"服务找人"。对开发者来说，这既是机会也是倒逼：光把界面做漂亮不够了，得让自己的能力**机器可读、可被编排**。

有点像给博客加结构化数据让搜索引擎读懂——只不过这次的对象从爬虫变成了 AI Agent。换句话说，如果你在做一个内容型或工具型产品，现在值得认真想一个问题：

> 如果 AI 要替用户完成这件事，它能读懂我的产品吗？

想清楚这个，比多写几个页面重要得多。

---

参考资料：[微信开放社区·云开发 AI 快速开始](https://developers.weixin.qq.com/miniprogram/dev/wxcloud/guide/ai/)、[腾讯云开发·接入大模型](https://cloud.tencent.com/developer/article/2673539)。文中生态数据来自 2026 年微信公开课及腾讯官方公开信息。
