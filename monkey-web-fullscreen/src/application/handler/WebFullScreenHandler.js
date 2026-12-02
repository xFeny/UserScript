import Site from "../common/Site";
import Tools from "../common/Tools";
import Store from "../common/Store";
import Consts from "../common/Consts";

/**
 * 网页全屏逻辑处理
 * `@match`网站 通过点击自有图标的方式
 * 非`@match`网站 通过对视频容器父元素添加相关CSS的方式
 */
export default {
  /**
   * 获取B站直播播放器控制栏右侧的功能图标列表
   * @description 图标从右到左排序：全屏、网页全屏、弹幕设置、弹幕开关、小窗模式（下标[0]为全屏图标）
   * @returns {NodeList} 图标元素的节点列表，按「全屏→网页全屏→弹幕设置→弹幕开关→小窗模式」顺序排列
   */
  getLiveIcons: () => (Tools.emitMousemove(App.player), Tools.querys(".right-area .icon")),
  isGMatch: () => Site.isGmMatch() && !Site.isBiliLive(),
  triggerIcon(name) {
    const index = Object.values(Site.icons).indexOf(name);
    const element = Site.isBiliLive() ? this.getLiveIcons()?.[index] : Tools.query(Site.getIcons()?.[name]);
    return Tools.fireMouseEvt(element, "click");
  },
  iconToFull(name) {
    const el = this.player ?? this.getVideoIFrame();
    const { height } = Tools.getRect(el) ?? { height: 0 };
    if (!this.triggerIcon(name) || !el) return;

    const condition = () => Boolean(Tools.getRect(el).height - height);
    Tools.waitFor(condition).then(() => this.runFsChangeCode());
  },
  toggleFullscreen() {
    if (!Tools.isTopWin() || Tools.isThrottle("_Full_")) return;
    if (this.isGMatch()) return this.iconToFull(Site.icons.full);
    document.exitFullscreen().catch(() => (this.enterWebFullscreen(), this.fsWrapper.requestFullscreen()));
  },
  toggleWebFullscreen(isTrusted) {
    if (this.isNoVideo() || Tools.isThrottle("_WebFull_")) return;
    if (this.isGMatch()) return this.iconToFull(Site.icons.webFull);

    if (this.isFullscreen && isTrusted) return document.exitFullscreen().catch(() => {}); // 由全屏切换到网页全屏
    this.fsWrapper ? this.exitWebFullscreen() : this.enterWebFullscreen();
  },
  /**
   * 进入网页全屏
   * 若容器层级超过阈值，容器“脱离”原DOM结构
   */
  enterWebFullscreen() {
    if (this.fsWrapper) return;
    const container = (this.fsWrapper = this.getVideoHostContainer()); // video的宿主容器元素
    if (!container || container.matches(":is(html, body)")) return this.adaptToWebFullscreen();

    container.scrollY = window.scrollY;
    const parents = Tools.getParents(container);
    const threshold = Store.DETACH_THRESHOLD.get(this.host);

    // 超过阈值 + (不是`iframe` 或 有`moveBefore`方法) → 执行分离
    const detach = parents.length > threshold && (container.matches(":not(iframe)") || Tools.hasMoveBefore());
    detach ? this.detachForFullscreen() : parents.forEach((el) => this.setWebFullAttr(el));

    // 视频容器宽高适应网页全屏变化
    this.adaptToWebFullscreen();
  },
  detachForFullscreen() {
    if (this.fsParent) return;
    this.fsNext = this.fsWrapper.nextSibling;
    this.fsParent = Tools.getParent(this.fsWrapper);

    document.body[Tools.hasMoveBefore() ? "moveBefore" : "insertBefore"](this.fsWrapper, null);
    this.fsWrapper.querySelector("video")?.play();
    this.setWebFullAttr(this.fsWrapper);
  },
  exitWebFullscreen() {
    if (!this.fsWrapper) return;
    const { scrollY } = this.fsWrapper;

    // 临时禁用平滑滚动：为了确保接下来的滚动操作是瞬间完成的（无动画）
    Tools.setStyle(this.docEle, "scroll-behavior", "auto", "important");

    Tools.querys(`[${Consts.webFull}]`).forEach((el) => Tools.attr(el, Consts.webFull));
    this.fsParent?.[Tools.hasMoveBefore() ? "moveBefore" : "insertBefore"](this.fsWrapper, this.fsNext); // 还原

    // 滚动到全屏前位置、恢复默认滚动效果
    requestAnimationFrame(() => (Tools.scrollTop(scrollY), Tools.setStyle(this.docEle, "scroll-behavior")));

    this.fsNext = this.fsWrapper = this.fsParent = null;
    this.videoParents.clear();
  },

  // ====================⇓⇓⇓ 获取视频容器相关逻辑 ⇓⇓⇓====================
  getVideoHostContainer() {
    return this.player ? this.getVideoContainer() : this.getVideoIFrame();
  },
  /**
   * 获取视频对应的 iframe 元素（优先匹配URL、其次匹配尺寸、最后匹配可见性）
   * @param {number} tol - 尺寸匹配允许的误差值，默认 5px
   * @returns {HTMLElement|null} 匹配到的 iframe 元素，未找到返回 null
   */
  getVideoIFrame(tol = 5) {
    if (!this.vMeta?.iFrame) return null;
    if (this.fsWrapper) return this.fsWrapper;

    const { vw, vh, iFrame } = this.vMeta;
    const { pathname, search } = new URL(iFrame);
    const partial = ((s) => s.slice(0, Math.floor(s.length * 0.8)))(decodeURIComponent(search));
    const vFrame = Tools.query(`iframe[src*="${pathname + partial}"]`) ?? Tools.query(`iframe[src="${iFrame}"]`);
    if (vFrame) return vFrame;

    const iFrames = Tools.getIFrames();
    const matchSize = ({ offsetWidth: w, offsetHeight: h }) => Math.abs(w - vw) < tol && Math.abs(h - vh) < tol;
    return iFrames.find(matchSize) ?? iFrames.find(Tools.isVisible);
  },
  getVideoContainer() {
    // 自定义网页全屏元素，支持多个选择器，返回第一个找到的元素
    const selector = Store.V_WRAPPER.get(this.topWin?.host)?.trim();
    const ctn = selector ? (this.player.closest(selector) ?? Tools.query(selector)) : null;
    return ctn ?? this.findVideoContainer(this.findCtrlContainer());
  },
  findCtrlContainer() {
    const ignore = ":not(.Drag-Control, .vjs-controls-disabled, .vjs-control-text, .xgplayer-prompt)";
    const selector = `[class*="contr" i]${ignore}, [id*="control"], [class*="ctrl"], [class*="progress"], [class*="volume"]`;

    let parent = Tools.getParent(this.player);
    while (parent && parent.offsetHeight <= this.player.offsetHeight) {
      if (Tools.query(selector, parent)) return parent;
      parent = Tools.getParent(parent);
    }

    return null;
  },
  videoParents: new Set(),
  findVideoContainer(container, max = 4, track = true) {
    container ??= Tools.getParent(this.player);
    if (!container.offsetHeight) container = Tools.getParent(container); // Youtube 存在这样的问题
    const { offsetWidth: cw, offsetHeight: ch } = container;
    if (track) this.videoParents.clear(); // 仅网页全屏时

    // 循环向上查找与初始元素宽高相等的父元素
    for (let parent = container, deep = 0; parent && deep < max; parent = Tools.getParent(parent), deep++) {
      if (parent.offsetWidth === cw && parent.offsetHeight === ch) container = parent;
      if (this.hasExplicitlySize(parent)) return container;
      if (track) this.videoParents.add(parent);
    }

    return container;
  },
  hasExplicitlySize(el) {
    const style = el.style;
    const regex = /^\d+(\.\d+)?(px|em|rem)$/;
    return ["width", "height"].some((prop) => {
      const value = style?.getPropertyValue(prop);
      return value && regex.test(value);
    });
  },
  // ====================⇑⇑⇑ 获取视频容器相关逻辑 ⇑⇑⇑====================

  /**
   * 适配网页全屏下视频父元素的宽高，确保视频全屏显示正常
   * @description 解决因外联CSS设置固定宽高，导致父元素宽高未适配的问题
   * @example 适配场景：https://www.toutiao.com/video/7579134807163060782、https://www.163.com/v/video/VO3QRCEH5.html
   */
  adaptToWebFullscreen() {
    const { vw, vh } = this.topWin;
    [...this.videoParents].reverse().forEach((el) => {
      if (!this.fsWrapper.contains(el)) return; // 元素不在全屏容器内，跳过
      const { offsetWidth: width, offsetHeight: height } = this.player;
      if (width === vw && height === vh && el.offsetHeight === vh) return; // 宽高已匹配，无需适配
      this.setWebFullAttr(el);
    });
  },
  setWebFullAttr(el) {
    const sroot = el.getRootNode();
    Tools.attr(el, Consts.webFull, true);
    if (Tools.isExecuted("__Added__", sroot)) return;
    if (sroot instanceof ShadowRoot) Tools.emitEvent("addStyle", { sroot });
  },
};
