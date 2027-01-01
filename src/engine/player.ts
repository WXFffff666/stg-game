/**
 * 玩家实体与飞船美术数据。
 *
 * TS 化说明（v3.1.23）：原先在 src/legacy/player.js（2161 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-player.mjs）。
 *
 *   ShipDesigns  1540 行 —— 飞船美术数据表（逐笔绘制指令与坐标数组）
 *   Player        747 行 —— 玩家实体（移动 / 受击 / 无敌帧 / 每帧 update+draw）
 *
 * 两者都不可手抄：美术数据里一个坐标错了外观就变形且难以定位，
 * Player 方法体涉及移动手感与受伤结算，改写风险高。
 * 脚本只做类型声明与导出，**数据与方法体都没动**。
 *
 * 运行时依赖（config / layerBinding / particles / game / player / DEBUG）
 * 全部收敛到 __deps() 这一个取用点，便于换心阶段统一替换。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 收敛而非内联：这些是 legacy 注入的全局（window.*），TS 的 Window 类型里
 * 没有它们。包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 */
function __deps(): {
  config: any;
  layerBinding: any;
  particles: any;
  game: any;
  player: any;
  debug: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    layerBinding: w.__layerBinding,
    particles: w.ParticleSystem,
    game: w.game,
    player: w.player,
    debug: w.DEBUG,
  };
}

/**
 * 飞船外观设计表（逐笔绘制指令）。
 *
 * 刻意标 Record<string, any>：每个设计是不同形状的数据结构
 * （有的带 wings 数组、有的带 cockpit 对象），精确建模会产生大量
 * 联合作与可选字段，而消费方（Player.draw）本就是按字段存在性分支。
 */
export const ShipDesigns: Record<string, any> = {

  // 1. attackSpeed: 带机翼拖痕的锐利箭形
  attackSpeed: function(ctx: any, s: any, color: any, time: any) {
    // Vanguard hull from the hangar illustration. Faction color remains an accent;
    // high-value alloy plates and a cool canopy are readable through bright projectiles.
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#b9d5d3';
    ctx.strokeStyle = '#effff5';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(0, -1.34*s);
    ctx.lineTo(.25*s,-.60*s);
    ctx.lineTo(.22*s,-.13*s);
    ctx.lineTo(.94*s,.43*s);
    ctx.lineTo(1.17*s,.78*s);
    ctx.lineTo(.54*s,.64*s);
    ctx.lineTo(.23*s,.40*s);
    ctx.lineTo(.15*s,.78*s);
    ctx.lineTo(-.15*s,.78*s);
    ctx.lineTo(-.23*s,.40*s);
    ctx.lineTo(-.54*s,.64*s);
    ctx.lineTo(-1.17*s,.78*s);
    ctx.lineTo(-.94*s,.43*s);
    ctx.lineTo(-.22*s,-.13*s);
    ctx.lineTo(-.25*s,-.60*s);
    ctx.closePath();
    ctx.fill();ctx.stroke();
    for (let side=-1;side<=1;side+=2) {
      ctx.fillStyle='#4c7086';
      ctx.beginPath();ctx.moveTo(side*.24*s,-.02*s);
      ctx.lineTo(side*.95*s,.53*s);ctx.lineTo(side*.48*s,.43*s);
      ctx.lineTo(side*.18*s,.23*s);ctx.closePath();ctx.fill();
      ctx.strokeStyle=color;ctx.lineWidth=1.5;
      ctx.beginPath();ctx.moveTo(side*.72*s,.52*s);ctx.lineTo(side*.54*s,.44*s);ctx.lineTo(side*.46*s,.27*s);ctx.stroke();
      ctx.fillStyle='#9be8d7';ctx.fillRect(side*.18*s - .07*s,.64*s,.14*s,.28*s);
    }
    ctx.fillStyle='#153a4c';ctx.strokeStyle='#8df4de';ctx.lineWidth=1.1;
    ctx.beginPath();ctx.moveTo(0,-.99*s);ctx.lineTo(.17*s,-.49*s);
    ctx.lineTo(0,-.24*s);ctx.lineTo(-.17*s,-.49*s);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle='#e9ffeb';ctx.fillRect(-.05*s,-.92*s,.1*s,.22*s);
  },

  // 2. counter: 宽阔的盾形船体
  counter: function(ctx: any, s: any, color: any, time: any) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.5);
    ctx.lineTo(-s * 1.2, -s * 0.1);
    ctx.lineTo(-s * 1.3, s * 0.5);
    ctx.lineTo(-s * 0.5, s * 1.0);
    ctx.lineTo(0, s * 0.85);
    ctx.lineTo(s * 0.5, s * 1.0);
    ctx.lineTo(s * 1.3, s * 0.5);
    ctx.lineTo(s * 1.2, -s * 0.1);
    ctx.closePath();
    ctx.fill();
    // 盾板图案
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, s * 0.2, s * 0.7, Math.PI * 0.1, Math.PI * 0.9);
    ctx.stroke();
    // 中央徽章
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, s * 0.1, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
  },

  // 3. crit: 带尖刺的棱角攻击形态
  crit: function(ctx: any, s: any, color: any, time: any) {
    ctx.fillStyle = color;
    ctx.beginPath();
    // 尖刺攻击性船体
    ctx.moveTo(0, -s * 1.3);
    ctx.lineTo(-s * 0.2, -s * 0.5);
    ctx.lineTo(-s * 0.8, -s * 0.6);
    ctx.lineTo(-s * 0.3, -s * 0.1);
    ctx.lineTo(-s * 1.0, s * 0.3);
    ctx.lineTo(-s * 0.2, s * 0.1);
    ctx.lineTo(-s * 0.4, s * 0.9);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(s * 0.4, s * 0.9);
    ctx.lineTo(s * 0.2, s * 0.1);
    ctx.lineTo(s * 1.0, s * 0.3);
    ctx.lineTo(s * 0.3, -s * 0.1);
    ctx.lineTo(s * 0.8, -s * 0.6);
    ctx.lineTo(s * 0.2, -s * 0.5);
    ctx.closePath();
    ctx.fill();
    // 暴击发光中心
    var pulse = 0.8 + Math.sin(time * 8) * 0.2;
    ctx.fillStyle = 'rgba(255,255,255,' + pulse + ')';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.6);
    ctx.lineTo(-s * 0.15, -s * 0.1);
    ctx.lineTo(s * 0.15, -s * 0.1);
    ctx.closePath();
    ctx.fill();
  },

  // 4. summon: 带环绕光点的浮动光环
  summon: function(ctx: any, s: any, color: any, time: any) {
    // 中央菱形
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.6);
    ctx.lineTo(-s * 0.35, 0);
    ctx.lineTo(0, s * 0.6);
    ctx.lineTo(s * 0.35, 0);
    ctx.closePath();
    ctx.fill();
    // 环绕光环
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.lineDashOffset = -time * 40;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // 环绕光点
    for (var i = 0; i < 3; i++) {
      var ang = time * 3 + (i / 3) * Math.PI * 2;
      var dx = Math.cos(ang) * s * 0.8;
      var dy = Math.sin(ang) * s * 0.8;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(dx, dy, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
      // 光点发光
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(dx, dy, s * 0.2, 0, Math.PI * 2);
      ctx.globalAlpha = 0.3;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  },

  // 5. elemental: 带闪烁效果的火焰形船体
  elemental: function(ctx: any, s: any, color: any, time: any) {
    // 闪烁火焰船体
    var flicker = 0.85 + Math.sin(time * 15 + 0.5) * 0.08 + Math.sin(time * 23) * 0.07;
    ctx.fillStyle = color;
    ctx.beginPath();
    // 火焰状波浪形
    ctx.moveTo(0, -s * 1.1);
    ctx.quadraticCurveTo(-s * 0.6, -s * 0.5, -s * 0.5, s * 0.1);
    ctx.quadraticCurveTo(-s * 0.8, s * 0.4, -s * 0.3, s * 0.8);
    ctx.quadraticCurveTo(-s * 0.1, s * 0.5, 0, s * 0.9);
    ctx.quadraticCurveTo(s * 0.1, s * 0.5, s * 0.3, s * 0.8);
    ctx.quadraticCurveTo(s * 0.8, s * 0.4, s * 0.5, s * 0.1);
    ctx.quadraticCurveTo(s * 0.6, -s * 0.5, 0, -s * 1.1);
    ctx.fill();
    // 内部炽热核心
    ctx.fillStyle = 'rgba(255,200,50,' + (0.5 * flicker) + ')';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.6);
    ctx.quadraticCurveTo(-s * 0.25, -s * 0.1, -s * 0.15, s * 0.3);
    ctx.quadraticCurveTo(0, s * 0.15, s * 0.15, s * 0.3);
    ctx.quadraticCurveTo(s * 0.25, -s * 0.1, 0, -s * 0.6);
    ctx.fill();
  },

  // 6. lifesteal: 带脉冲的弧形有机形态
  lifesteal: function(ctx: any, s: any, color: any, time: any) {
    var pulse = 1 + Math.sin(time * 4) * 0.15;
    // 有机弧形船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.0 * pulse);
    ctx.bezierCurveTo(-s * 0.9, -s * 0.6, -s * 1.1, s * 0.3, -s * 0.2, s * 0.85);
    ctx.bezierCurveTo(-s * 0.05, s * 0.5, s * 0.05, s * 0.5, s * 0.2, s * 0.85);
    ctx.bezierCurveTo(s * 1.1, s * 0.3, s * 0.9, -s * 0.6, 0, -s * 1.0 * pulse);
    ctx.fill();
    // 脉冲血管
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    for (var i = 0; i < 3; i++) {
      var ty = -s * 0.4 + i * s * 0.35;
      ctx.beginPath();
      ctx.moveTo(-s * 0.3, ty - s * 0.05);
      ctx.quadraticCurveTo(0, ty + s * 0.08, s * 0.3, ty - s * 0.05);
      ctx.stroke();
    }
  },

  // 7. shield: 带屏障环的菱形
  shield: function(ctx: any, s: any, color: any, time: any) {
    // 菱形船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.lineTo(-s * 0.55, 0);
    ctx.lineTo(0, s * 0.9);
    ctx.lineTo(s * 0.55, 0);
    ctx.closePath();
    ctx.fill();
    // 内部刻面
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.45);
    ctx.lineTo(-s * 0.25, 0);
    ctx.lineTo(0, s * 0.1);
    ctx.lineTo(s * 0.25, 0);
    ctx.closePath();
    ctx.fill();
    // 屏障环(旋转)
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.95, 0, Math.PI * 2);
    ctx.stroke();
    // 环缺口(护盾能量缝隙)
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.95, -0.3, 0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.95, Math.PI - 0.3, Math.PI + 0.3);
    ctx.stroke();
  },

  // 8. poison: 锯齿状生物有机形态
  poison: function(ctx: any, s: any, color: any, time: any) {
    // 锯齿生物船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.0);
    ctx.lineTo(-s * 0.2, -s * 0.5);
    ctx.lineTo(-s * 0.7, -s * 0.3);
    ctx.lineTo(-s * 0.35, -s * 0.05);
    ctx.lineTo(-s * 0.9, s * 0.35);
    ctx.lineTo(-s * 0.25, s * 0.15);
    ctx.lineTo(-s * 0.45, s * 0.85);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(s * 0.45, s * 0.85);
    ctx.lineTo(s * 0.25, s * 0.15);
    ctx.lineTo(s * 0.9, s * 0.35);
    ctx.lineTo(s * 0.35, -s * 0.05);
    ctx.lineTo(s * 0.7, -s * 0.3);
    ctx.lineTo(s * 0.2, -s * 0.5);
    ctx.closePath();
    ctx.fill();
    // 底部滴落效果
    ctx.fillStyle = color;
    for (var i = 0; i < 3; i++) {
      var dx = (i - 1) * s * 0.3;
      var drop = Math.sin(time * 3 + i) * s * 0.2;
      ctx.beginPath();
      ctx.arc(dx, s * 0.85 + drop, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  // 9. ice: 带霜冻粒子的晶体棱角形态
  ice: function(ctx: any, s: any, color: any, time: any) {
    // 棱角晶体形态
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.1);
    ctx.lineTo(-s * 0.35, -s * 0.5);
    ctx.lineTo(-s * 0.75, -s * 0.2);
    ctx.lineTo(-s * 0.35, s * 0.1);
    ctx.lineTo(-s * 0.65, s * 0.65);
    ctx.lineTo(-s * 0.15, s * 0.35);
    ctx.lineTo(0, s * 0.85);
    ctx.lineTo(s * 0.15, s * 0.35);
    ctx.lineTo(s * 0.65, s * 0.65);
    ctx.lineTo(s * 0.35, s * 0.1);
    ctx.lineTo(s * 0.75, -s * 0.2);
    ctx.lineTo(s * 0.35, -s * 0.5);
    ctx.closePath();
    ctx.fill();
    // 晶体刻面线
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.6);
    ctx.lineTo(-s * 0.2, s * 0.1);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(s * 0.2, s * 0.1);
    ctx.lineTo(0, -s * 0.6);
    ctx.stroke();
    // 霜冻粒子(边缘附近的小点)
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (var i = 0; i < 5; i++) {
      var fx = Math.sin(time * 2 + i * 1.3) * s * 0.7;
      var fy = -s * 0.5 + Math.cos(time * 3 + i) * s * 0.4;
      ctx.beginPath();
      ctx.arc(fx, fy, s * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  // 10. barrage: 宽阔展开的机翼
  barrage: function(ctx: any, s: any, color: any, time: any) {
    // 宽阔机翼形态
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.7);
    ctx.lineTo(-s * 1.3, s * 0.1);
    ctx.lineTo(-s * 0.9, s * 0.55);
    ctx.lineTo(-s * 0.2, s * 0.25);
    ctx.lineTo(0, s * 0.8);
    ctx.lineTo(s * 0.2, s * 0.25);
    ctx.lineTo(s * 0.9, s * 0.55);
    ctx.lineTo(s * 1.3, s * 0.1);
    ctx.closePath();
    ctx.fill();
    // 机翼面板线
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.2);
    ctx.lineTo(-s * 1.0, s * 0.25);
    ctx.moveTo(0, -s * 0.2);
    ctx.lineTo(s * 1.0, s * 0.25);
    ctx.stroke();
    // 机头
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -s * 0.35, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
  },

  // 11. gravity: 带扭曲环的圆形
  gravity: function(ctx: any, s: any, color: any, time: any) {
    // 中央球体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2);
    ctx.fill();
    // 扭曲环(扩张与收缩)
    for (var i = 0; i < 3; i++) {
      var ringPhase = time * 2 + i * 2.1;
      var ringRadius = s * 0.7 + Math.sin(ringPhase) * s * 0.2;
      var ringAlpha = 0.3 + Math.sin(ringPhase) * 0.2;
      ctx.strokeStyle = color;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 1 + i * 0.5;
      ctx.beginPath();
      ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 明亮核心
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
    ctx.fill();
  },

  // 12. void: 带紫色发光的暗色三角形
  void: function(ctx: any, s: any, color: any, time: any) {
    // 暗色三角形船体
    ctx.fillStyle = '#1a0a2e';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.lineTo(-s * 0.7, s * 0.6);
    ctx.lineTo(-s * 0.15, s * 0.2);
    ctx.lineTo(0, s * 0.8);
    ctx.lineTo(s * 0.15, s * 0.2);
    ctx.lineTo(s * 0.7, s * 0.6);
    ctx.closePath();
    ctx.fill();
    // 内部紫色符文线
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.6);
    ctx.lineTo(0, s * 0.4);
    ctx.moveTo(-s * 0.35, s * 0.05);
    ctx.lineTo(s * 0.35, s * 0.05);
    ctx.stroke();
    // 脉动虚空中心
    var voidPulse = 0.5 + Math.sin(time * 3) * 0.3;
    ctx.fillStyle = 'rgba(170,102,255,' + voidPulse + ')';
    ctx.beginPath();
    ctx.arc(0, -s * 0.1, s * 0.3, 0, Math.PI * 2);
    ctx.fill();
    // 边缘发光
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.lineTo(-s * 0.7, s * 0.6);
    ctx.lineTo(s * 0.7, s * 0.6);
    ctx.closePath();
    ctx.stroke();
  },

  // 13. thunder: 闪电形
  thunder: function(ctx: any, s: any, color: any, time: any) {
    // 闪电形船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-s * 0.15, -s * 1.1);
    ctx.lineTo(-s * 0.5, -s * 0.1);
    ctx.lineTo(-s * 0.1, -s * 0.05);
    ctx.lineTo(-s * 0.6, s * 0.6);
    ctx.lineTo(s * 0.1, s * 0.05);
    ctx.lineTo(-s * 0.05, s * 0.1);
    ctx.lineTo(s * 0.3, s * 0.85);
    ctx.lineTo(s * 0.15, s * 0.1);
    ctx.lineTo(s * 0.5, -s * 0.2);
    ctx.lineTo(s * 0.05, -s * 0.05);
    ctx.lineTo(s * 0.4, -s * 0.7);
    ctx.lineTo(-s * 0.1, -s * 0.1);
    ctx.closePath();
    ctx.fill();
    // 分叉火花
    var sparkTime = time * 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 0.8;
    for (var i = 0; i < 4; i++) {
      if (Math.sin(sparkTime + i * 2) > 0.5) {
        var sx = (i - 1.5) * s * 0.4;
        ctx.beginPath();
        ctx.moveTo(sx, s * 0.1);
        ctx.lineTo(sx + s * 0.3 * (i % 2 === 0 ? 1 : -1), s * 0.15);
        ctx.stroke();
      }
    }
  },

  // 14. wind: 带拖线后掠的空气动力学形态
  wind: function(ctx: any, s: any, color: any, time: any) {
    // 空气动力学后掠船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.0);
    ctx.bezierCurveTo(-s * 0.3, -s * 0.5, -s * 0.8, s * 0.15, -s * 0.35, s * 0.75);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(s * 0.35, s * 0.75);
    ctx.bezierCurveTo(s * 0.8, s * 0.15, s * 0.3, -s * 0.5, 0, -s * 1.0);
    ctx.fill();
    // 风流拖线
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    for (var i = 0; i < 3; i++) {
      var lx = (i - 1) * s * 0.3;
      var lineLen = s * 0.5 + Math.sin(time * 8 + i) * s * 0.15;
      ctx.beginPath();
      ctx.moveTo(lx, s * 0.3);
      ctx.lineTo(lx, s * 0.3 + lineLen);
      ctx.stroke();
    }
  },

  // 15. shadow: 半透明闪烁形态
  shadow: function(ctx: any, s: any, color: any, time: any) {
    var flickerAlpha = 0.5 + Math.sin(time * 6) * 0.15 + Math.sin(time * 11) * 0.1;
    // 幽灵船体 - 多次绘制以产生闪烁
    ctx.globalAlpha = flickerAlpha;
    // 主体形态
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.85);
    ctx.lineTo(-s * 0.6, s * 0.1);
    ctx.lineTo(-s * 0.3, s * 0.75);
    ctx.lineTo(0, s * 0.35);
    ctx.lineTo(s * 0.3, s * 0.75);
    ctx.lineTo(s * 0.6, s * 0.1);
    ctx.closePath();
    ctx.fill();
    // 偏移的幽灵副本
    var ghostOffX = Math.sin(time * 5) * s * 0.2;
    var ghostOffY = Math.cos(time * 4) * s * 0.15;
    ctx.globalAlpha = flickerAlpha * 0.4;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(ghostOffX, -s * 0.85 + ghostOffY);
    ctx.lineTo(-s * 0.6 + ghostOffX, s * 0.1 + ghostOffY);
    ctx.lineTo(-s * 0.3 + ghostOffX, s * 0.75 + ghostOffY);
    ctx.lineTo(ghostOffX, s * 0.35 + ghostOffY);
    ctx.lineTo(s * 0.3 + ghostOffX, s * 0.75 + ghostOffY);
    ctx.lineTo(s * 0.6 + ghostOffX, s * 0.1 + ghostOffY);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  },

  // 16. holy: 带辐射光芒的十字/星形
  holy: function(ctx: any, s: any, color: any, time: any) {
    // 星十字船体(4 角星)
    var radPulse = 0.7 + Math.sin(time * 3) * 0.3;
    ctx.fillStyle = color;
    ctx.beginPath();
    // 顶部点
    ctx.moveTo(0, -s * 1.0);
    ctx.lineTo(s * 0.15, -s * 0.25);
    // 右侧点
    ctx.lineTo(s * 1.0, 0);
    ctx.lineTo(s * 0.15, s * 0.15);
    // 底部点
    ctx.lineTo(0, s * 0.8);
    ctx.lineTo(-s * 0.15, s * 0.15);
    // 左侧点
    ctx.lineTo(-s * 1.0, 0);
    ctx.lineTo(-s * 0.15, -s * 0.25);
    ctx.closePath();
    ctx.fill();
    // 辐射中心
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.25 * radPulse, 0, Math.PI * 2);
    ctx.fill();
    // 辐射光线
    ctx.fillStyle = 'rgba(255,255,255,' + (0.15 * radPulse) + ')';
    for (var i = 0; i < 8; i++) {
      var rayAng = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(rayAng) * s * 1.1, Math.sin(rayAng) * s * 1.1);
      ctx.lineTo(Math.cos(rayAng + 0.1) * s * 0.5, Math.sin(rayAng + 0.1) * s * 0.5);
      ctx.closePath();
      ctx.fill();
    }
  },

  // 17. blood: 带滴落效果的攻击性尖刺形态
  blood: function(ctx: any, s: any, color: any, time: any) {
    // 攻击性尖刺船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.1);
    ctx.lineTo(-s * 0.25, -s * 0.4);
    ctx.lineTo(-s * 0.7, -s * 0.5);
    ctx.lineTo(-s * 0.2, 0);
    ctx.lineTo(-s * 0.9, s * 0.3);
    ctx.lineTo(-s * 0.15, s * 0.2);
    ctx.lineTo(-s * 0.5, s * 0.8);
    ctx.lineTo(0, s * 0.35);
    ctx.lineTo(s * 0.5, s * 0.8);
    ctx.lineTo(s * 0.15, s * 0.2);
    ctx.lineTo(s * 0.9, s * 0.3);
    ctx.lineTo(s * 0.2, 0);
    ctx.lineTo(s * 0.7, -s * 0.5);
    ctx.lineTo(s * 0.25, -s * 0.4);
    ctx.closePath();
    ctx.fill();
    // 血滴效果
    for (var i = 0; i < 3; i++) {
      var bx = (i - 1) * s * 0.35;
      var by = s * 0.7 + i * s * 0.12;
      var dropY = by + Math.abs(Math.sin(time * 4 + i * 2)) * s * 0.3;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(bx - s * 0.06, by);
      ctx.quadraticCurveTo(bx, dropY + s * 0.1, bx + s * 0.06, by);
      ctx.fill();
    }
  },

  // 18. magnet: 带能量弧的光环
  magnet: function(ctx: any, s: any, color: any, time: any) {
    // 磁性光环核心
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2);
    ctx.stroke();
    // 内部毂
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.4);
    ctx.lineTo(-s * 0.25, s * 0.1);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(s * 0.25, s * 0.1);
    ctx.closePath();
    ctx.fill();
    // 环绕光环的能量弧
    for (var i = 0; i < 4; i++) {
      var arcAngle = time * 3 + (i / 4) * Math.PI * 2;
      var arcStart = arcAngle;
      var arcEnd = arcAngle + 0.8 + Math.sin(time * 5 + i) * 0.3;
      var arcR = s * 0.7;
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 + Math.sin(time * 4 + i) * 0.3) + ')';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, arcR, arcStart, arcEnd);
      ctx.stroke();
    }
    // 中心点
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2);
    ctx.fill();
  },

  // 19. mirror: 两个重叠的半透明形态
  mirror: function(ctx: any, s: any, color: any, time: any) {
    // 左半部 - 上半
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.lineTo(-s * 0.5, 0);
    ctx.lineTo(-s * 0.3, s * 0.7);
    ctx.lineTo(0, s * 0.2);
    ctx.closePath();
    ctx.fill();
    // 右半部 - 下半(镜像)
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.2);
    ctx.lineTo(s * 0.3, -s * 0.7);
    ctx.lineTo(s * 0.5, 0);
    ctx.lineTo(0, s * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // 镜像线
    var mirrorAngle = time * 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(mirrorAngle) * s * 0.8, Math.sin(mirrorAngle) * s * 0.8);
    ctx.lineTo(Math.cos(mirrorAngle + Math.PI) * s * 0.8, Math.sin(mirrorAngle + Math.PI) * s * 0.8);
    ctx.stroke();
  },

  // 20. time: 带指针旋转的沙漏形态
  time: function(ctx: any, s: any, color: any, time: any) {
    // 沙漏形态
    ctx.fillStyle = color;
    ctx.beginPath();
    // 上部腔室
    ctx.moveTo(-s * 0.6, -s * 0.85);
    ctx.lineTo(s * 0.6, -s * 0.85);
    ctx.lineTo(s * 0.15, -s * 0.05);
    ctx.lineTo(-s * 0.15, -s * 0.05);
    ctx.closePath();
    ctx.fill();
    // 下部腔室
    ctx.beginPath();
    ctx.moveTo(-s * 0.6, s * 0.85);
    ctx.lineTo(s * 0.6, s * 0.85);
    ctx.lineTo(s * 0.15, s * 0.05);
    ctx.lineTo(-s * 0.15, s * 0.05);
    ctx.closePath();
    ctx.fill();
    // 中央颈部
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, -s * 0.1);
    ctx.lineTo(s * 0.2, -s * 0.1);
    ctx.lineTo(s * 0.25, s * 0.1);
    ctx.lineTo(-s * 0.25, s * 0.1);
    ctx.closePath();
    ctx.fill();
    // 旋转指针
    var handAngle = time * 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(handAngle) * s * 0.5, Math.sin(handAngle) * s * 0.5);
    ctx.stroke();
    // 较短的分针
    var shortAngle = time * 0.5;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(shortAngle) * s * 0.3, Math.sin(shortAngle) * s * 0.3);
    ctx.stroke();
    // 中心点
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2);
    ctx.fill();
  },

  // 21. fury: 带怒火烈焰的攻击性棱角形态
  fury: function(ctx: any, s: any, color: any, time: any) {
    // 攻击性棱角船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.2);
    ctx.lineTo(-s * 0.3, -s * 0.4);
    ctx.lineTo(-s * 0.9, -s * 0.2);
    ctx.lineTo(-s * 0.4, s * 0.1);
    ctx.lineTo(-s * 0.7, s * 0.7);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(s * 0.7, s * 0.7);
    ctx.lineTo(s * 0.4, s * 0.1);
    ctx.lineTo(s * 0.9, -s * 0.2);
    ctx.lineTo(s * 0.3, -s * 0.4);
    ctx.closePath();
    ctx.fill();
    // 尖端怒火火焰效果
    var flameFlicker = 0.6 + Math.sin(time * 12) * 0.2 + Math.sin(time * 18) * 0.15;
    ctx.fillStyle = 'rgba(255,0,68,' + flameFlicker + ')';
    for (var i = 0; i < 3; i++) {
      var fx = (i - 1) * s * 0.35;
      var fy = s * 0.7 + Math.sin(time * 8 + i * 2) * s * 0.15;
      ctx.beginPath();
      ctx.moveTo(fx - s * 0.08, fy);
      ctx.quadraticCurveTo(fx, fy + s * 0.2, fx + s * 0.08, fy);
      ctx.fill();
    }
    // 中央怒火核心
    var corePulse = 0.7 + Math.sin(time * 6) * 0.3;
    ctx.fillStyle = 'rgba(255,255,255,' + corePulse + ')';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.15, 0, Math.PI * 2);
    ctx.fill();
  },

  // 22. luck: 带闪烁的四叶草形态
  luck: function(ctx: any, s: any, color: any, time: any) {
    // 四叶草形态
    ctx.fillStyle = color;
    var leafSize = s * 0.55;
    for (var i = 0; i < 4; i++) {
      var angle = (i / 4) * Math.PI * 2 - Math.PI / 2;
      var lx = Math.cos(angle) * s * 0.35;
      var ly = Math.sin(angle) * s * 0.35;
      ctx.beginPath();
      ctx.arc(lx, ly, leafSize * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    // 中央连接
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
    // 茎
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.2);
    ctx.quadraticCurveTo(s * 0.15, s * 0.6, 0, s * 0.9);
    ctx.stroke();
    // 闪烁效果
    ctx.fillStyle = '#ffffff';
    for (var j = 0; j < 5; j++) {
      var sparkAngle = time * 3 + j * 1.26;
      var sparkR = s * 0.7 + Math.sin(time * 4 + j) * s * 0.15;
      var sx = Math.cos(sparkAngle) * sparkR;
      var sy = Math.sin(sparkAngle) * sparkR;
      var sparkSize = s * 0.06 + Math.sin(time * 8 + j * 2) * s * 0.03;
      ctx.beginPath();
      ctx.arc(sx, sy, sparkSize, 0, Math.PI * 2);
      ctx.fill();
    }
    // 中心的幸运星
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2);
    ctx.fill();
  },

  // 23. sonic: 带同心声波环的声波发射器
  sonic: function(ctx: any, s: any, color: any, time: any) {
    // 中央扬声器主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.45, 0, Math.PI * 2);
    ctx.fill();
    // 内部锥体
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // 声波环(向外扩展)
    for (var i = 0; i < 3; i++) {
      var wavePhase = (time * 3 + i * 2.1) % (Math.PI * 2);
      var waveRadius = s * 0.5 + Math.sin(wavePhase) * s * 0.35;
      var waveAlpha = 0.4 - (i * 0.1) + Math.sin(wavePhase) * 0.2;
      ctx.strokeStyle = color;
      ctx.globalAlpha = Math.max(0, waveAlpha);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, waveRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 机翼鳍(左右)
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-s * 0.4, -s * 0.15);
    ctx.lineTo(-s * 1.0, -s * 0.5);
    ctx.lineTo(-s * 1.1, s * 0.2);
    ctx.lineTo(-s * 0.5, s * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.4, -s * 0.15);
    ctx.lineTo(s * 1.0, -s * 0.5);
    ctx.lineTo(s * 1.1, s * 0.2);
    ctx.lineTo(s * 0.5, s * 0.3);
    ctx.closePath();
    ctx.fill();
    // 机头尖端
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.8);
    ctx.lineTo(-s * 0.12, -s * 0.45);
    ctx.lineTo(s * 0.12, -s * 0.45);
    ctx.closePath();
    ctx.fill();
  },

  // 24. nature: 带藤蔓卷须的有机叶片形态
  nature: function(ctx: any, s: any, color: any, time: any) {
    // 主叶片主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.1);
    ctx.quadraticCurveTo(-s * 0.8, -s * 0.3, -s * 0.5, s * 0.3);
    ctx.quadraticCurveTo(-s * 0.2, s * 0.6, 0, s * 0.9);
    ctx.quadraticCurveTo(s * 0.2, s * 0.6, s * 0.5, s * 0.3);
    ctx.quadraticCurveTo(s * 0.8, -s * 0.3, 0, -s * 1.1);
    ctx.fill();
    // 叶脉(中心线)
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.lineTo(0, s * 0.7);
    ctx.stroke();
    // 侧叶脉
    for (var i = 0; i < 3; i++) {
      var vy = -s * 0.5 + i * s * 0.4;
      var vx = s * 0.3 + i * s * 0.05;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, vy);
      ctx.quadraticCurveTo(vx * 0.5, vy - s * 0.1, vx, vy - s * 0.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, vy);
      ctx.quadraticCurveTo(-vx * 0.5, vy - s * 0.1, -vx, vy - s * 0.15);
      ctx.stroke();
    }
    // 藤蔓卷须(动画)
    for (var j = 0; j < 2; j++) {
      var side = j === 0 ? -1 : 1;
      var tendrilPhase = time * 2 + j * 1.5;
      var tx = side * s * 0.6 + Math.sin(tendrilPhase) * s * 0.15;
      var ty = s * 0.3 + Math.cos(tendrilPhase) * s * 0.1;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(side * s * 0.4, s * 0.1);
      ctx.quadraticCurveTo(tx, ty, tx + side * s * 0.2, ty + s * 0.15);
      ctx.stroke();
    }
    // 生命光芒核心
    var glowPulse = 0.6 + Math.sin(time * 3) * 0.3;
    ctx.fillStyle = 'rgba(255,255,255,' + glowPulse + ')';
    ctx.beginPath();
    ctx.arc(0, -s * 0.3, s * 0.15, 0, Math.PI * 2);
    ctx.fill();
  },

  // 25. psychic: 带环绕符号的虚空之眼形态
  psychic: function(ctx: any, s: any, color: any, time: any) {
    // 眼睛形船体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.quadraticCurveTo(-s * 0.9, -s * 0.2, -s * 0.8, s * 0.1);
    ctx.quadraticCurveTo(-s * 0.5, s * 0.6, 0, s * 0.8);
    ctx.quadraticCurveTo(s * 0.5, s * 0.6, s * 0.8, s * 0.1);
    ctx.quadraticCurveTo(s * 0.9, -s * 0.2, 0, -s * 0.9);
    ctx.fill();
    // 内部虹膜
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // 瞳孔
    ctx.fillStyle = '#220022';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
    ctx.fill();
    // 心灵符号(环绕标记)
    for (var i = 0; i < 4; i++) {
      var markAngle = time * 2 + (i / 4) * Math.PI * 2;
      var markR = s * 0.65 + Math.sin(time * 3 + i) * s * 0.1;
      var mx = Math.cos(markAngle) * markR;
      var my = Math.sin(markAngle) * markR;
      var markPulse = 0.5 + Math.sin(time * 5 + i * 1.5) * 0.3;
      ctx.fillStyle = 'rgba(255,68,255,' + markPulse + ')';
      ctx.beginPath();
      // 小菱形标记
      ctx.moveTo(mx, my - s * 0.1);
      ctx.lineTo(mx + s * 0.07, my);
      ctx.lineTo(mx, my + s * 0.1);
      ctx.lineTo(mx - s * 0.07, my);
      ctx.closePath();
      ctx.fill();
    }
    // 心灵光环
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.3 + Math.sin(time * 4) * 0.15;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.9 + Math.sin(time * 2) * s * 0.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  },

  // 27. minion: 带环绕魔仆的恶魔角形态
  minion: function(ctx: any, s: any, color: any, time: any) {
    // 带角的恶魔主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.5);
    ctx.lineTo(-s * 0.35, -s * 0.2);
    ctx.lineTo(-s * 0.5, -s * 0.7);
    ctx.lineTo(-s * 0.25, -s * 0.3);
    ctx.lineTo(-s * 0.7, s * 0.1);
    ctx.lineTo(-s * 0.2, s * 0.0);
    ctx.lineTo(-s * 0.4, s * 0.7);
    ctx.lineTo(0, s * 0.4);
    ctx.lineTo(s * 0.4, s * 0.7);
    ctx.lineTo(s * 0.2, s * 0.0);
    ctx.lineTo(s * 0.7, s * 0.1);
    ctx.lineTo(s * 0.25, -s * 0.3);
    ctx.lineTo(s * 0.5, -s * 0.7);
    ctx.lineTo(s * 0.35, -s * 0.2);
    ctx.closePath();
    ctx.fill();
    // 恶魔角
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, -s * 0.4);
    ctx.lineTo(-s * 0.55, -s * 0.95);
    ctx.lineTo(-s * 0.15, -s * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.3, -s * 0.4);
    ctx.lineTo(s * 0.55, -s * 0.95);
    ctx.lineTo(s * 0.15, -s * 0.5);
    ctx.closePath();
    ctx.fill();
    // 血球发光
    var orbPulse = 0.5 + Math.sin(time * 5) * 0.3;
    ctx.fillStyle = 'rgba(255,68,136,' + orbPulse + ')';
    ctx.beginPath();
    ctx.arc(0, -s * 0.05, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
    // 环绕的魔仆灵魂
    for (var i = 0; i < 3; i++) {
      var ang = time * 2.5 + (i / 3) * Math.PI * 2;
      var ox = Math.cos(ang) * s * 0.85;
      var oy = Math.sin(ang) * s * 0.85;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.arc(ox, oy, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  },

  // 28. data: 带数据流的六边形扫描仪
  data: function(ctx: any, s: any, color: any, time: any) {
    // 六边形主体
    ctx.fillStyle = color;
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
      var hx = Math.cos(angle) * s * 0.7;
      var hy = Math.sin(angle) * s * 0.7;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fill();
    // 内部六边形(更深色)
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    for (var j = 0; j < 6; j++) {
      var innerAngle = (j / 6) * Math.PI * 2 - Math.PI / 2;
      var ix = Math.cos(innerAngle) * s * 0.45;
      var iy = Math.sin(innerAngle) * s * 0.45;
      if (j === 0) ctx.moveTo(ix, iy);
      else ctx.lineTo(ix, iy);
    }
    ctx.closePath();
    ctx.fill();
    // 扫描线(旋转)
    var scanAngle = time * 4;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(scanAngle) * s * 0.65, Math.sin(scanAngle) * s * 0.65);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // 数据流粒子
    for (var k = 0; k < 4; k++) {
      var streamAngle = time * 3 + (k / 4) * Math.PI * 2;
      var sr = s * 0.3 + Math.sin(time * 5 + k) * s * 0.15;
      var sx = Math.cos(streamAngle) * sr;
      var sy = Math.sin(streamAngle) * sr;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(sx, sy, s * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // 中央数据核心
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.15, 0, Math.PI * 2);
    ctx.fill();
  },

  // 24. rune: 带发光符文的玄奥符文雕刻船体
  rune: function(ctx: any, s: any, color: any, time: any) {
    // 八边形符文船体
    ctx.fillStyle = color;
    ctx.beginPath();
    for (var i = 0; i < 8; i++) {
      var angle = (i / 8) * Math.PI * 2 - Math.PI / 2;
      var r = (i % 2 === 0) ? s * 1.0 : s * 0.7;
      var px = Math.cos(angle) * r;
      var py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // 符文符号线
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.2;
    // 内部三角形
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.45);
    ctx.lineTo(-s * 0.35, s * 0.2);
    ctx.lineTo(s * 0.35, s * 0.2);
    ctx.closePath();
    ctx.stroke();
    // 十字条
    ctx.beginPath();
    ctx.moveTo(-s * 0.25, -s * 0.1);
    ctx.lineTo(s * 0.25, -s * 0.1);
    ctx.moveTo(0, -s * 0.45);
    ctx.lineTo(0, s * 0.2);
    ctx.stroke();
    // 脉动符文光芒
    var runeGlow = 0.4 + Math.sin(time * 5) * 0.3;
    ctx.fillStyle = 'rgba(255,170,68,' + runeGlow + ')';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
  },

  // 25. star: 带辐射尖角的星形船体
  star: function(ctx: any, s: any, color: any, time: any) {
    // 五角星形态
    ctx.fillStyle = color;
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
      var r = (i % 2 === 0) ? s * 1.1 : s * 0.5;
      var px = Math.cos(angle) * r;
      var py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // 内部星形细节
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    for (var j = 0; j < 10; j++) {
      var a2 = (j / 10) * Math.PI * 2 - Math.PI / 2;
      var r2 = (j % 2 === 0) ? s * 0.6 : s * 0.25;
      var px2 = Math.cos(a2) * r2;
      var py2 = Math.sin(a2) * r2;
      if (j === 0) ctx.moveTo(px2, py2);
      else ctx.lineTo(px2, py2);
    }
    ctx.closePath();
    ctx.fill();
    // 辐射光芒
    var starPulse = 0.5 + Math.sin(time * 4) * 0.3;
    ctx.fillStyle = 'rgba(255,255,170,' + starPulse + ')';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.3, 0, Math.PI * 2);
    ctx.fill();
    // 环绕闪光
    var sparkAngle = time * 3;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(Math.cos(sparkAngle) * s * 0.8, Math.sin(sparkAngle) * s * 0.8, s * 0.08, 0, Math.PI * 2);
    ctx.fill();
  },

  // 26. darkGold: 带金色微光的硬币形船体
  darkGold: function(ctx: any, s: any, color: any, time: any) {
    // 圆形硬币主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.9, 0, Math.PI * 2);
    ctx.fill();
    // 内环
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.65, 0, Math.PI * 2);
    ctx.stroke();
    // 美元符号 / 金币符号
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = 'bold ' + Math.round(s * 0.9) + 'px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 0);
    // 旋转金色微光
    var shimmerAngle = time * 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.05, shimmerAngle, shimmerAngle + Math.PI * 0.6);
    ctx.stroke();
    // 推进用机翼鳍
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-s * 0.7, s * 0.3);
    ctx.lineTo(-s * 1.2, s * 0.8);
    ctx.lineTo(-s * 0.5, s * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.7, s * 0.3);
    ctx.lineTo(s * 1.2, s * 0.8);
    ctx.lineTo(s * 0.5, s * 0.7);
    ctx.closePath();
    ctx.fill();
  },

  // 29. storm: 带风流拖线的漩涡螺旋形态
  storm: function(ctx: any, s: any, color: any, time: any) {
    // 螺旋风流船体
    ctx.fillStyle = color;
    ctx.beginPath();
    var spiralPoints = 8;
    for (var i = 0; i < spiralPoints; i++) {
      var angle = (i / spiralPoints) * Math.PI * 2 + time * 3;
      var r = s * (0.4 + (i / spiralPoints) * 0.6);
      var px = Math.cos(angle) * r * 0.6;
      var py = Math.sin(angle) * r - s * 0.3;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // 中央漩涡核心
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.arc(0, -s * 0.2, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
    // 风流拖线(动画)
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    for (var j = 0; j < 4; j++) {
      var trailAngle = time * 4 + (j / 4) * Math.PI * 2;
      var trailR = s * 0.8 + Math.sin(time * 3 + j) * s * 0.2;
      var tx = Math.cos(trailAngle) * trailR * 0.5;
      var ty = Math.sin(trailAngle) * trailR * 0.5 + s * 0.2;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      var curve = Math.sin(time * 5 + j * 1.5) * s * 0.3;
      ctx.quadraticCurveTo(tx + curve, ty + s * 0.2, tx, ty + s * 0.5);
      ctx.stroke();
    }
    // 机头发光
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -s * 0.7, s * 0.12, 0, Math.PI * 2);
    ctx.fill();
  },

  // 30. soul: 带漂浮灵魂球体的幽灵形态
  soul: function(ctx: any, s: any, color: any, time: any) {
    // 幽灵半透明船体
    var ghostAlpha = 0.6 + Math.sin(time * 3) * 0.15;
    ctx.globalAlpha = ghostAlpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.quadraticCurveTo(-s * 0.8, -s * 0.3, -s * 0.6, s * 0.2);
    ctx.quadraticCurveTo(-s * 0.7, s * 0.6, -s * 0.3, s * 0.85);
    ctx.quadraticCurveTo(0, s * 0.6, s * 0.3, s * 0.85);
    ctx.quadraticCurveTo(s * 0.7, s * 0.6, s * 0.6, s * 0.2);
    ctx.quadraticCurveTo(s * 0.8, -s * 0.3, 0, -s * 0.9);
    ctx.fill();
    ctx.globalAlpha = 1;
    // 灵魂核心(发光球体)
    var corePulse = 0.6 + Math.sin(time * 4) * 0.3;
    ctx.fillStyle = 'rgba(255,255,255,' + corePulse + ')';
    ctx.beginPath();
    ctx.arc(0, -s * 0.1, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
    // 环绕的灵魂球体
    for (var i = 0; i < 5; i++) {
      var orbAngle = time * 2 + (i / 5) * Math.PI * 2;
      var orbR = s * 0.7 + Math.sin(time * 3 + i * 1.2) * s * 0.15;
      var ox = Math.cos(orbAngle) * orbR;
      var oy = Math.sin(orbAngle) * orbR * 0.6;
      var orbAlpha = 0.4 + Math.sin(time * 5 + i * 2) * 0.3;
      ctx.fillStyle = color;
      ctx.globalAlpha = orbAlpha;
      ctx.beginPath();
      ctx.arc(ox, oy, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  },

  // 31. genesis: 带随机粒子效果的宇宙星云形态
  genesis: function(ctx: any, s: any, color: any, time: any) {
    // 星云云团主体
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    for (var i = 0; i < 12; i++) {
      var angle = (i / 12) * Math.PI * 2;
      var r = s * (0.6 + Math.sin(time * 2 + i * 0.8) * 0.25);
      var px = Math.cos(angle) * r;
      var py = Math.sin(angle) * r - s * 0.1;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // 内部宇宙层
    for (var j = 0; j < 3; j++) {
      var layerAlpha = 0.3 - j * 0.08;
      var layerR = s * (0.5 - j * 0.12);
      var layerAngle = time * (1.5 + j * 0.5);
      ctx.fillStyle = j === 0 ? '#ffffff' : (j === 1 ? '#aaaaff' : '#ffaaaa');
      ctx.globalAlpha = layerAlpha;
      ctx.beginPath();
      ctx.arc(Math.cos(layerAngle) * s * 0.1, Math.sin(layerAngle) * s * 0.1 - s * 0.1, layerR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 随机闪烁粒子
    for (var k = 0; k < 8; k++) {
      var sparkAngle = time * 3 + k * 0.8;
      var sparkR = s * 0.9 + Math.sin(time * 4 + k * 1.5) * s * 0.3;
      var sx = Math.cos(sparkAngle) * sparkR;
      var sy = Math.sin(sparkAngle) * sparkR;
      var sparkSize = s * 0.04 + Math.sin(time * 6 + k * 2) * s * 0.02;
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.5 + Math.sin(time * 5 + k) * 0.3;
      ctx.beginPath();
      ctx.arc(sx, sy, sparkSize, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 中央创生核心
    var coreGlow = 0.7 + Math.sin(time * 3) * 0.3;
    ctx.fillStyle = 'rgba(255,255,255,' + coreGlow + ')';
    ctx.beginPath();
    ctx.arc(0, -s * 0.1, s * 0.18, 0, Math.PI * 2);
    ctx.fill();
  },

  // 32. explosive: 带引线火花与爆炸点缀的炸弹形船体
  explosive: function(ctx: any, s: any, color: any, time: any) {
    // 圆形炸弹主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.65, 0, Math.PI * 2);
    ctx.fill();
    // 引线柄
    ctx.strokeStyle = '#ccaa66';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.65);
    ctx.quadraticCurveTo(s * 0.15, -s * 0.85, s * 0.1, -s * 1.05);
    ctx.stroke();
    // 引线火花(动画)
    var sparkPulse = 0.6 + Math.sin(time * 12) * 0.4;
    ctx.fillStyle = 'rgba(255,220,50,' + sparkPulse + ')';
    ctx.beginPath();
    ctx.arc(s * 0.1, -s * 1.1, s * 0.12 * sparkPulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,200,0,0.3)';
    ctx.beginPath();
    ctx.arc(s * 0.1, -s * 1.1, s * 0.25 * sparkPulse, 0, Math.PI * 2);
    ctx.fill();
    // 底部鳍
    ctx.fillStyle = '#cc6600';
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, s * 0.5);
    ctx.lineTo(-s * 0.6, s * 0.85);
    ctx.lineTo(-s * 0.15, s * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.3, s * 0.5);
    ctx.lineTo(s * 0.6, s * 0.85);
    ctx.lineTo(s * 0.15, s * 0.55);
    ctx.closePath();
    ctx.fill();
    // 爆炸裂纹弧(动画)
    var crackAlpha = 0.3 + Math.sin(time * 8) * 0.2;
    ctx.strokeStyle = 'rgba(255,255,100,' + crackAlpha + ')';
    ctx.lineWidth = 1.5;
    for (var i = 0; i < 4; i++) {
      var crackAngle = time * 5 + i * 1.6;
      var crackLen = s * 0.25 + Math.sin(time * 7 + i) * s * 0.1;
      var cx = Math.cos(crackAngle) * s * 0.65;
      var cy = Math.sin(crackAngle) * s * 0.65;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(crackAngle) * crackLen, cy + Math.sin(crackAngle) * crackLen);
      ctx.stroke();
    }
    // 热核心
    var corePulse = 0.5 + Math.sin(time * 6) * 0.3;
    ctx.fillStyle = 'rgba(255,200,50,' + corePulse + ')';
    ctx.beginPath();
    ctx.arc(0, s * 0.05, s * 0.18, 0, Math.PI * 2);
    ctx.fill();
  },

  // 33. mech: 带齿轮细节的机械棱角形态
  mech: function(ctx: any, s: any, color: any, time: any) {
    // 棱角机甲主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.9);
    ctx.lineTo(-s * 0.5, -s * 0.5);
    ctx.lineTo(-s * 0.7, 0);
    ctx.lineTo(-s * 0.5, s * 0.5);
    ctx.lineTo(-s * 0.2, s * 0.75);
    ctx.lineTo(s * 0.2, s * 0.75);
    ctx.lineTo(s * 0.5, s * 0.5);
    ctx.lineTo(s * 0.7, 0);
    ctx.lineTo(s * 0.5, -s * 0.5);
    ctx.closePath();
    ctx.fill();
    // 肩部装甲板
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.moveTo(-s * 0.45, -s * 0.1);
    ctx.lineTo(-s * 0.85, -s * 0.2);
    ctx.lineTo(-s * 0.8, s * 0.1);
    ctx.lineTo(-s * 0.4, s * 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.45, -s * 0.1);
    ctx.lineTo(s * 0.85, -s * 0.2);
    ctx.lineTo(s * 0.8, s * 0.1);
    ctx.lineTo(s * 0.4, s * 0.05);
    ctx.closePath();
    ctx.fill();
    // 面罩视窗狭缝(脉冲)
    var visorPulse = 0.7 + Math.sin(time * 4) * 0.3;
    ctx.fillStyle = 'rgba(255,255,255,' + visorPulse + ')';
    ctx.fillRect(-s * 0.25, -s * 0.3, s * 0.5, s * 0.1);
    // 机械关节圆
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(-s * 0.3, s * 0.6, s * 0.13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s * 0.3, s * 0.6, s * 0.13, 0, Math.PI * 2);
    ctx.stroke();
    // 旋转齿轮徽章
    var gearAngle = time * 2;
    ctx.save();
    ctx.translate(0, s * 0.15);
    ctx.rotate(gearAngle);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 散热口发光
    var ventAlpha = 0.3 + Math.sin(time * 5) * 0.2;
    ctx.fillStyle = 'rgba(200,220,255,' + ventAlpha + ')';
    ctx.beginPath();
    ctx.arc(-s * 0.15, s * 0.45, s * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s * 0.15, s * 0.45, s * 0.06, 0, Math.PI * 2);
    ctx.fill();
  },

  // 34. tech: 带数据流的电路板六边形设计
  tech: function(ctx: any, s: any, color: any, time: any) {
    // 六边形船体
    ctx.fillStyle = color;
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
      var hx = Math.cos(angle) * s * 0.8;
      var hy = Math.sin(angle) * s * 0.8;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fill();
    // 内部六边形电路迹线
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var j = 0; j < 6; j++) {
      var ia = (j / 6) * Math.PI * 2 - Math.PI / 2;
      var ix = Math.cos(ia) * s * 0.45;
      var iy = Math.sin(ia) * s * 0.45;
      if (j === 0) ctx.moveTo(ix, iy);
      else ctx.lineTo(ix, iy);
    }
    ctx.closePath();
    ctx.stroke();
    // 径向电路线
    for (var k = 0; k < 6; k++) {
      var ca = (k / 6) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ca) * s * 0.45, Math.sin(ca) * s * 0.45);
      ctx.lineTo(Math.cos(ca) * s * 0.15, Math.sin(ca) * s * 0.15);
      ctx.stroke();
    }
    // 扫描线(水平扫描)
    var scanY = Math.sin(time * 3) * s * 0.65;
    ctx.strokeStyle = 'rgba(100,220,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-s * 0.65, scanY);
    ctx.lineTo(s * 0.65, scanY);
    ctx.stroke();
    // 数据节点点(旋转)
    for (var n = 0; n < 4; n++) {
      var nodeAngle = time * 2.5 + (n / 4) * Math.PI * 2;
      var nx = Math.cos(nodeAngle) * s * 0.65;
      var ny = Math.sin(nodeAngle) * s * 0.65;
      var nodeAlpha = 0.5 + Math.sin(time * 6 + n) * 0.4;
      ctx.fillStyle = 'rgba(255,255,255,' + nodeAlpha + ')';
      ctx.beginPath();
      ctx.arc(nx, ny, s * 0.06, 0, Math.PI * 2);
      ctx.fill();
    }
    // 中央数据核心
    var corePulse = 0.6 + Math.sin(time * 5) * 0.3;
    ctx.fillStyle = 'rgba(255,255,255,' + corePulse + ')';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.12, 0, Math.PI * 2);
    ctx.fill();
    // 科技机翼扩展件
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, -s * 0.1);
    ctx.lineTo(-s * 1.0, -s * 0.35);
    ctx.lineTo(-s * 0.95, s * 0.15);
    ctx.lineTo(-s * 0.45, s * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.5, -s * 0.1);
    ctx.lineTo(s * 1.0, -s * 0.35);
    ctx.lineTo(s * 0.95, s * 0.15);
    ctx.lineTo(s * 0.45, s * 0.15);
    ctx.closePath();
    ctx.fill();
  },

  // 35. chaos: 带混沌效果的动态几何形态
  chaos: function(ctx: any, s: any, color: any, time: any) {
    // 不稳定的变化船体 - 顶点振荡
    var numPoints = 8;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (var i = 0; i < numPoints; i++) {
      var baseAngle = (i / numPoints) * Math.PI * 2 - Math.PI / 2;
      var wobble = Math.sin(time * 4 + i * 1.3) * 0.2 + Math.sin(time * 7 + i * 0.7) * 0.15;
      var r = s * (0.5 + 0.5 * (0.6 + wobble));
      var px = Math.cos(baseAngle) * r;
      var py = Math.sin(baseAngle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // 混沌内碎屑(旋转碎片)
    var shardAngle = time * 3.5;
    for (var j = 0; j < 4; j++) {
      var sa = shardAngle + (j / 4) * Math.PI * 2;
      var sr = s * 0.35;
      var sx = Math.cos(sa) * sr;
      var sy = Math.sin(sa) * sr;
      var shardPulse = 0.4 + Math.sin(time * 6 + j * 1.7) * 0.3;
      ctx.fillStyle = 'rgba(255,255,255,' + shardPulse + ')';
      ctx.beginPath();
      ctx.moveTo(sx, sy - s * 0.08);
      ctx.lineTo(sx + s * 0.1, sy + s * 0.04);
      ctx.lineTo(sx - s * 0.1, sy + s * 0.04);
      ctx.closePath();
      ctx.fill();
    }
    // 瓦解粒子(向外旋转)
    for (var k = 0; k < 6; k++) {
      var pAngle = time * 5 + k * 1.05;
      var pR = s * 0.8 + Math.sin(time * 4 + k * 1.3) * s * 0.3;
      var px2 = Math.cos(pAngle) * pR;
      var py2 = Math.sin(pAngle) * pR;
      var pSize = s * 0.05 + Math.sin(time * 8 + k * 2) * s * 0.03;
      var pAlpha = 0.3 + Math.sin(time * 6 + k * 1.5) * 0.3;
      ctx.fillStyle = color;
      ctx.globalAlpha = pAlpha;
      ctx.beginPath();
      ctx.arc(px2, py2, pSize, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 混沌能量闪光
    var flashFreq = Math.sin(time * 11) * Math.sin(time * 13);
    var flashAlpha = Math.max(0, flashFreq * 0.35);
    ctx.fillStyle = 'rgba(255,255,255,' + flashAlpha + ')';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
    // 不稳定的游走核心
    var coreShiftX = Math.sin(time * 5) * s * 0.08;
    var coreShiftY = Math.cos(time * 7) * s * 0.08;
    ctx.fillStyle = '#ff88cc';
    ctx.beginPath();
    ctx.arc(coreShiftX, coreShiftY, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
};

export class Player {
  /*
   * 字段在 constructor 里动态赋值（x / y / vx / vy / stats / weapons /
   * invincible / _modifiers …）。TS 要求先声明，逐个补会漏，且与 legacy
   * 的"随手挂字段"风格冲突。用索引签名一次性放行 —— 精确建模留给后续
   * 按功能收窄；本轮判据是"行为不变"。
   */
  [k: string]: any;

  constructor(x: any, y: any) {
    // 位置
    this.x = x != null ? x : (__deps().config).BALANCE.CANVAS_WIDTH / 2;
    this.y = y != null ? y : (__deps().config).BALANCE.CANVAS_HEIGHT * 0.8;

    // 实体元数据(引擎契约)
    this.category = 'player';
    this.drawLayer = (__deps().layerBinding)      ? (__deps().layerBinding).layerFor(this, 'Player')      : 5;
    this.active = true;

    // 核心属性(默认值,由 applyFaction 覆盖)
    this.hp = (__deps().config).BALANCE.PLAYER_BASE_HP;
    this.maxHp = (__deps().config).BALANCE.PLAYER_BASE_HP;
    this.shield = 0;
    this.maxShield = 0;
    this.speed = (__deps().config).BALANCE.PLAYER_BASE_SPEED;
    this.hitboxRadius = (__deps().config).BALANCE.PLAYER_HITBOX_RADIUS;
    this.hitRadius = this.hitboxRadius;

    // 无敌帧(剩余毫秒)
    this.invincibleTimer = 0;

    // 流派身份
    this.factionId = null;
    this.factionColor = '#00ddff';

    // 属性系统内部
    this._baseStats = {};
    this._modifiers = {};   // { stat: [mod, ...] }
    this.stats = {};        // 计算结果 — 供武器/技能/UI 读取
    this._recalcDirty = false; // 属性重算 dirty 标记(帧末 flushRecalc 统一执行)

    // 护盾回复率(每秒,除非流派授予否则为 0)
    this.shieldRegen = 0;

    // 护盾计时器(护盾流 passive: 每 N 毫秒获得新护盾)
    this.shieldTimer = 0;
    this.shieldTimerInterval = 15000; // 默认 15 秒
    this.shieldTimerAmount = 0; // 每次触发的护盾量

    // 吸血光环 on-kill 治疗百分比
    this.characterId = null;
    this.characterColor = null;
    this.characterTrailColor = null;
    this.characterTrait = null;

    // 引擎拖尾计时器
    this._engineTrailTimer = 0;
    this._engineTrailInterval = 0.14; // 拖尾粒子的间隔秒数

    // 飞船动画的视觉时间累加器与倾侧角（零分配）
    this._visualTime = 0;
    this._bankAngle = 0;
    this._grazeFlashTimer = 0;
    this._afterimageTimer = 0;
    this._afterimageCursor = 0;
    this._afterimages = [
      { x: 0, y: 0, alpha: 0, bank: 0 },
      { x: 0, y: 0, alpha: 0, bank: 0 },
      { x: 0, y: 0, alpha: 0, bank: 0 },
      { x: 0, y: 0, alpha: 0, bank: 0 },
      { x: 0, y: 0, alpha: 0, bank: 0 },
      { x: 0, y: 0, alpha: 0, bank: 0 },
    ];

    // SkillManager 引用(通过 linkSkillManager 设置)
    this._skillManager = null;

    // --- 触摸/拖动跟随模式（按住即跟手，子弹直线向前） ---
    this._touchActive = false;
    this._touchX = 0;
    this._touchY = 0;
    this._pointerFollowOffsetY = 35;

    // 每秒吸血上限追踪 (C8)
    this._lifestealThisSecond = 0;
    this._lifestealSecondTimer = 0;
  }

  // ====================================================================
  //  核心循环
  // ====================================================================

  update(dt: any) {
    var prevX = this.x;
    var prevY = this.y;

    // --- 按住拖动：飞机跟手；未按住：平滑跟随指针 ---
    const flightGame = __deps().game;
    const keys = flightGame?.flightKeys as Set<string> | undefined;
    if (flightGame?.flightInputMode === 'keyboard' && keys) {
      const dx = Number(keys.has('ArrowRight') || keys.has('KeyD')) - Number(keys.has('ArrowLeft') || keys.has('KeyA'));
      const dy = Number(keys.has('ArrowDown') || keys.has('KeyS')) - Number(keys.has('ArrowUp') || keys.has('KeyW'));
      const speed = this.speed * Math.min(dt, 0.08) / (Math.hypot(dx, dy) || 1);
      const r = this.hitboxRadius;
      this.x = Math.max(r, Math.min(flightGame.width - r, this.x + dx * speed));
      this.y = Math.max(r, Math.min(flightGame.height - r, this.y + dy * speed));
      // Keep dash direction meaningful during keyboard flight, without auto-follow after key release.
      flightGame.mouseX = this.x + dx * 40;
      flightGame.mouseY = this.y + dy * 40;
    } else if (this._touchActive && this._touchX !== undefined) {
      this.x = this._touchX;
      this.y = this._touchY - this._pointerFollowOffsetY;
      // 边界检查
      var r = this.hitboxRadius;
      this.x = Math.max(r, Math.min((__deps().game).width - r, this.x));
      this.y = Math.max(r, Math.min((__deps().game).height - r, this.y));
    } else {
      var b = (__deps().config).BALANCE;
      var lerp = ((__deps().game) && (__deps().game).isMobile)
        ? (b.PLAYER_POINTER_LERP_MOBILE || 0.72)
        : (b.PLAYER_POINTER_LERP || 0.62);
      var speedRatio = this.speed / (__deps().config).BALANCE.PLAYER_BASE_SPEED;
      // Preserve the 60Hz response at every refresh rate and after a slow frame.
      var follow = 1 - Math.pow(1 - Math.max(0, Math.min(1, lerp * speedRatio)), Math.max(0, Math.min(dt, 0.08)) * 60);

      this.x += ((__deps().game).mouseX - this.x) * follow;
      this.y += ((__deps().game).mouseY - this.y) * follow;

      // 限制在画布边界内(命中半径保证飞船完全可见)
      var r = this.hitboxRadius;
      this.x = Math.max(r, Math.min((__deps().game).width - r, this.x));
      this.y = Math.max(r, Math.min((__deps().game).height - r, this.y));
    }

    // --- 引擎拖尾粒子与机身倾侧动效(零分配) ---
    var dx = this.x - prevX;
    var dy = this.y - prevY;
    var targetBank = Math.max(-0.24, Math.min(0.24, dx * 0.025));
    this._bankAngle += (targetBank - this._bankAngle) * Math.min(1, dt * 14);
    if (this._grazeFlashTimer > 0) this._grazeFlashTimer = Math.max(0, this._grazeFlashTimer - dt);

    // 衰减相位冲刺残影，并在冲刺期间写入环形缓冲
    for (var ai = 0; ai < this._afterimages.length; ai++) {
      if (this._afterimages[ai].alpha > 0) {
        this._afterimages[ai].alpha = Math.max(0, this._afterimages[ai].alpha - dt * 3.2);
      }
    }
    var _goCtrl = typeof window !== 'undefined' ? (window as any).grazeOverdrive : null;
    var _goFx = _goCtrl && typeof _goCtrl.effects === 'function' ? _goCtrl.effects() : null;
    if (_goFx && _goFx.isDashing) {
      this._afterimageTimer += dt;
      if (this._afterimageTimer >= 0.038) {
        this._afterimageTimer = 0;
        var slot = this._afterimages[this._afterimageCursor];
        slot.x = this.x;
        slot.y = this.y;
        slot.alpha = 0.55;
        slot.bank = this._bankAngle;
        this._afterimageCursor = (this._afterimageCursor + 1) % this._afterimages.length;
      }
    }

    var moved = Math.sqrt(dx * dx + dy * dy);
    if (moved > 3) {
      this._engineTrailTimer += dt;
      while (this._engineTrailTimer >= this._engineTrailInterval) {
        this._engineTrailTimer -= this._engineTrailInterval;
        // 在飞船后方生成拖尾(与运动方向相反)
        var trailX = this.x - dx * 0.5 + (Math.random() - 0.5) * 6;
        var trailY = this.y - dy * 0.5 + (Math.random() - 0.5) * 6;
        (__deps().particles).engineTrail(trailX, trailY, this.characterTrailColor || this.factionColor);
      }
    } else {
      this._engineTrailTimer = 0;
    }

    // --- 无敌倒计时(dt 为秒,计时器为毫秒) ---
    if (this.invincibleTimer > 0) {
      this.invincibleTimer -= dt * 1000;
      if (this.invincibleTimer < 0) {
        this.invincibleTimer = 0;
      }
    }
    // v3.3 天赋冷却：圣盾护体(lethalBlock) 冷却计时 + 韧性抗控(ccReduction)
    if (this._lethalBlockCd && this._lethalBlockCd > 0) {
      this._lethalBlockCd = Math.max(0, this._lethalBlockCd - dt * 1000);
    }
    if (this.stats && this.stats.ccReduction && this.stats.ccReduction > 0) {
      var _ccAccel = Math.min(0.8, this.stats.ccReduction);
      if (this.slowTimer && this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt * 1000 * _ccAccel);
      if (this.freezeTimer && this.freezeTimer > 0) this.freezeTimer = Math.max(0, this.freezeTimer - dt * 1000 * _ccAccel);
    }

    // --- 每秒吸血上限追踪 (C8) ---
    this._lifestealSecondTimer += dt;
    if (this._lifestealSecondTimer >= 1.0) {
      this._lifestealSecondTimer -= 1.0;
      this._lifestealThisSecond = 0;
    }

    // --- 护盾回复 ---
    if (this.shieldRegen > 0 && this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + this.shieldRegen * dt);
    }

    // --- 护盾计时器(护盾流 passive: 周期性授予护盾) ---
    if (this.shieldTimerAmount > 0) {
      this.shieldTimer += dt * 1000;
      if (this.shieldTimer >= this.shieldTimerInterval) {
        this.shieldTimer -= this.shieldTimerInterval;
        // 授予护盾(堆叠至 maxShield)
        var newShield = Math.min(this.maxShield, this.shield + this.shieldTimerAmount);
        if (newShield > this.shield) {
          this.shield = newShield;
          (__deps().particles).shieldBreak(this.x, this.y, 'rgba(100,180,255,0.6)');
        }
      }
    }

    // --- 狂怒流派: 低血加攻效果 ---
    if (this.stats.lowHpBonus && this.stats.rageThreshold) {
      var hpPct = this.hp / Math.max(this.maxHp, 1);
      var threshold = this.stats.rageThreshold;
      if (hpPct <= threshold && !this._furyActive) {
        // 进入狂怒状态：临时增加攻击力
        this._furyActive = true;
        this._furyMod = { stat: 'attack', op: 'multiply', value: this.stats.lowHpBonus };
        this._addModifier(this._furyMod);
        // 狂怒视觉效果
        if ((__deps().particles)) {
          (__deps().particles).damageNumber(this.x, this.y - 30, '💢 狂怒!', '#ff0044');
        }
      } else if (hpPct > threshold && this._furyActive) {
        // 退出狂怒状态：移除临时加成
        this._furyActive = false;
        if (this._furyMod) {
          this._removeModifier(this._furyMod);
          this._furyMod = null;
        }
      }
    }

    // --- 幸运流派: 掉落率加成 ---
    if (this.stats.dropRateBonus && !this._luckApplied) {
      this._luckApplied = true;
      this._luckMod = { stat: 'dropRate', op: 'add', value: this.stats.dropRateBonus };
      this._addModifier(this._luckMod);
    }

    // --- 血祭流派: HP再生 ---
    if (this.stats.hpRegen && this.stats.hpRegen > 0) {
      if (!this._hpRegenTimer) this._hpRegenTimer = 0;
      this._hpRegenTimer += dt;
      if (this._hpRegenTimer >= 1.0) { // heal every 1 second
        this._hpRegenTimer = 0;
        if (this.hp < this.maxHp) {
          this.heal(this.stats.hpRegen);
        }
      }
    }

    // --- 血祭流派: 低血量攻击力加成 (bloodRage) ---
    if (this.stats.bloodRageThreshold && this.stats.bloodRageDamage) {
      var _bloodHpPct = this.hp / Math.max(this.maxHp, 1);
      if (_bloodHpPct <= this.stats.bloodRageThreshold && !this._bloodRageActive) {
        this._bloodRageActive = true;
        this._bloodRageMod = { stat: 'attack', op: 'multiply', value: this.stats.bloodRageDamage };
        this._addModifier(this._bloodRageMod);
        if ((__deps().particles)) {
          (__deps().particles).damageNumber(this.x, this.y - 30, '🩸 血怒!', '#cc0000');
        }
      } else if (_bloodHpPct > this.stats.bloodRageThreshold && this._bloodRageActive) {
        this._bloodRageActive = false;
        if (this._bloodRageMod) {
          this._removeModifier(this._bloodRageMod);
          this._bloodRageMod = null;
        }
      }
    }

    // --- 暗影流派: 隐身机制 (受击后触发) ---
    if (this.stats.stealthDuration && this.stats.stealthCooldown) {
      if (this._stealthCooldownTimer > 0) {
        this._stealthCooldownTimer -= dt * 1000;
      }
      if (this._stealthActive) {
        this._stealthTimer -= dt * 1000;
        if (this._stealthTimer <= 0) {
          this._stealthActive = false;
          this._stealthDamageMult = 1;
          // 触发 onStealthEnd 条件触发器
          if (this._skillManager && typeof this._skillManager.onStealthEnd === 'function') {
            this._skillManager.onStealthEnd();
          }
        }
      }
    }

    // --- 视觉时间累加器 ---
    this._visualTime += dt;
  }

  // ====================================================================
  //  渲染
  // ====================================================================

  draw(ctx: any) {
    // --- 相位冲刺残影（世界坐标，先于机身绘制）---
    for (var gi = 0; gi < this._afterimages.length; gi++) {
      var g = this._afterimages[gi];
      if (g.alpha <= 0.02) continue;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.bank);
      ctx.globalAlpha = g.alpha * 0.5;
      ctx.fillStyle = this.characterColor || this.factionColor || '#44ddff';
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(-9, 10);
      ctx.lineTo(0, 6);
      ctx.lineTo(9, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    var _goCtrl = typeof window !== 'undefined' ? (window as any).grazeOverdrive : null;
    var _goFx = _goCtrl && typeof _goCtrl.effects === 'function' ? _goCtrl.effects() : null;

    // 受击无敌：半透明闪烁，不再整架消失
    var invAlpha = 1;
    if (this.invincibleTimer > 0) {
      invAlpha = 0.75 + Math.sin(this._visualTime * 10) * 0.12;
    }

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = invAlpha;

    // --- 过载光环 / 过载就绪脉动环 ---
    if (_goFx && _goFx.isOverdrive) {
      var odAngle = this._visualTime * 5.2;
      ctx.strokeStyle = '#ffdd55';
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(0, 0, this.hitboxRadius + 16, odAngle, odAngle + Math.PI * 0.75);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, this.hitboxRadius + 16, odAngle + Math.PI, odAngle + Math.PI * 1.75);
      ctx.stroke();
      ctx.globalAlpha = invAlpha;
    } else if (_goFx && _goFx.ready) {
      var readyPulse = 0.25 + 0.2 * Math.sin(this._visualTime * 7);
      ctx.strokeStyle = '#66ffee';
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = readyPulse;
      ctx.beginPath();
      ctx.arc(0, 0, this.hitboxRadius + 13 + Math.sin(this._visualTime * 7) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = invAlpha;
    }

    // --- 擦弹电弧瞬闪 ---
    if (this._grazeFlashTimer > 0) {
      ctx.strokeStyle = '#88ffff';
      ctx.lineWidth = 2;
      ctx.globalAlpha = Math.min(0.85, this._grazeFlashTimer * 4);
      ctx.beginPath();
      ctx.arc(0, 0, this.hitboxRadius + 18 * (1 - this._grazeFlashTimer * 3), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = invAlpha;
    }

    // --- 暗影隐身视觉(隐身时半透明) ---
    if (this._stealthActive) {
      ctx.globalAlpha = 0.4 + Math.sin(this._visualTime * 6) * 0.1;
    }

    // --- 护盾视觉(飞船后方半透明圆环) ---
    if (this.shield > 0) {
      var shieldRatio = this.shield / Math.max(this.maxShield, 1);
      var shieldRadius = this.hitboxRadius + 8;
      var shieldAlpha = 0.15 + shieldRatio * 0.2;

      // 外发光环
      ctx.strokeStyle = this.factionColor;
      ctx.globalAlpha = shieldAlpha;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, shieldRadius, 0, Math.PI * 2);
      ctx.stroke();

      // 内部填充
      ctx.fillStyle = this.factionColor;
      ctx.globalAlpha = shieldAlpha * 0.4;
      ctx.beginPath();
      ctx.arc(0, 0, shieldRadius, 0, Math.PI * 2);
      ctx.fill();

      // 护盾回复脉冲效果
      if (this.shieldRegen > 0 && this.shield < this.maxShield) {
        var pulseR = shieldRadius + Math.sin(this._visualTime * 3) * 3;
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.2 + Math.sin(this._visualTime * 3) * 0.1) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.globalAlpha = invAlpha;
    }

    // --- 机身倾侧 + 推进器尾焰 ---
    ctx.save();
    if (this._bankAngle) ctx.rotate(this._bankAngle);
    {
      var flameLen = 8 + Math.sin(this._visualTime * 28) * 3 + (_goFx && (_goFx.isDashing || _goFx.isOverdrive) ? 7 : 0);
      ctx.fillStyle = (_goFx && _goFx.isOverdrive) ? '#ffdd55' : (this.characterTrailColor || this.factionColor || '#44ddff');
      ctx.globalAlpha = 0.72 * invAlpha;
      ctx.beginPath();
      ctx.moveTo(-4, 9);
      ctx.lineTo(0, 10 + flameLen);
      ctx.lineTo(4, 9);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.8 * invAlpha;
      ctx.beginPath();
      ctx.moveTo(-2, 9);
      ctx.lineTo(0, 9 + flameLen * 0.55);
      ctx.lineTo(2, 9);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = invAlpha;
    }

    // --- 绘制飞船设计 ---
    {
      var s = 19;
      // Common airframe contour and cockpit tell friendly ships apart from warm enemy silhouettes.
      // Existing 87 faction designs remain intact; the hitbox indicator below remains unscaled.
      ctx.fillStyle = '#102a36';
      ctx.strokeStyle = '#9de4dc';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.12);
      ctx.lineTo(-s * .25, -s * .45);
      ctx.lineTo(-s * .95, s * .7);
      ctx.lineTo(-s * .52, s * .65);
      ctx.lineTo(-s * .22, s * .4);
      ctx.lineTo(-s * .13,s * .9);
      ctx.lineTo(s * .13,s * .9);
      ctx.lineTo(s * .22,s * .4);
      ctx.lineTo(s * .52,s * .65);
      ctx.lineTo(s * .95,s * .7);
      ctx.lineTo(s * .25,-s * .45);
      ctx.closePath();ctx.fill();ctx.stroke();
      var design = ShipDesigns[this.factionId];
      if (design) {
        design(ctx, s, this.factionColor, this._visualTime);
      } else {
        ctx.fillStyle = this.factionColor;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(-s * 0.7, s * 0.8);
        ctx.lineTo(s * 0.7, s * 0.8);
        ctx.closePath();
        ctx.fill();
      }
      // 战机专属翼尖标识色点
      if (this.characterColor) {
        ctx.fillStyle = this.characterColor;
        ctx.beginPath();
        ctx.arc(-s * 0.62, s * 0.45, 2.2, 0, Math.PI * 2);
        ctx.arc(s * 0.62, s * 0.45, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // --- 无敌环(轻微) ---
    if (this.invincibleTimer > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.globalAlpha = 0.25 * invAlpha;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, this.hitboxRadius + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // --- v3.7 弹幕判定核心指示器 (经典 STG 清晰判定点，置顶绘制) ---
    {
      var coreR = Math.max(2.6, Math.min(6, (this.hitboxRadius || 5) * 0.72));
      var corePulse = 1 + Math.sin(this._visualTime * 10) * 0.08;
      // 深色外描边确保在任何特效下可见
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = 'rgba(10, 6, 22, 0.78)';
      ctx.beginPath();
      ctx.arc(0, 0, coreR * corePulse + 1.4, 0, Math.PI * 2);
      ctx.fill();
      // 高对比度霓虹环
      ctx.strokeStyle = (_goFx && _goFx.isOverdrive) ? '#ffdd55' : '#ff3366';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, coreR * corePulse + 0.4, 0, Math.PI * 2);
      ctx.stroke();
      // 纯白判定实心核
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.8, coreR * 0.62), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ====================================================================
  //  流派应用
  // ====================================================================

  applyFaction(factionId: any) {
    var faction = (__deps().config).FACTIONS[factionId];
    if (!faction) return;

    this.factionId = factionId;
    this.factionColor = faction.color;
    this._baseStats = Object.assign({}, faction.baseStats);

    this.requestRecalc();

    // 通过 SkillManager 应用流派核心被动(若可用)
    if (this._skillManager && typeof this._skillManager.applyFactionPassive === 'function') {
      this._skillManager.applyFactionPassive();
    }
  }

  /**
   * 链接 SkillManager 实例(SkillManager 创建后调用)。
   * 若流派被动尚未应用,也会触发应用。
   */
  linkSkillManager(sm: any) {
    this._skillManager = sm;
  }

  /**
   * 在流派基础属性之上应用战机/角色属性修正。
   * 修复（v3.2）：GAME_CONFIG.CHARACTERS 使用 baseStats 而非 statModifiers，
   * 此前 `if (!char.statModifiers) return` 导致所有战机选择从未生效。
   */
  applyCharacter(characterId: any) {
    var char = (__deps().config).CHARACTERS && (__deps().config).CHARACTERS[characterId];
    var mods = char && (char.statModifiers || char.baseStats);
    if (!char || !mods) return;

    this.characterId = characterId;
    this.characterColor = char.color || null;
    this.characterTrailColor = char.trailColor || char.color || null;
    this.characterTrait = char.passiveTrait || null;

    // 对基础属性应用乘法修正（攻/血/速/射速）
    if (mods.attack && mods.attack !== 1.0) {
      this._baseStats.attack = (this._baseStats.attack || 1.0) * mods.attack;
    }
    if (mods.hp && mods.hp !== 1.0) {
      this._baseStats.hp = (this._baseStats.hp || (__deps().config).BALANCE.PLAYER_BASE_HP) * mods.hp;
    }
    if (mods.speed && mods.speed !== 1.0) {
      this._baseStats.speed = (this._baseStats.speed || (__deps().config).BALANCE.PLAYER_BASE_SPEED) * mods.speed;
    }
    if (mods.attackSpeed && mods.attackSpeed !== 1.0) {
      this._baseStats.attackSpeed = (this._baseStats.attackSpeed || 1.0) * mods.attackSpeed;
    }

    // 加法类属性（暴击/护甲/闪避/弹道/护盾/吸血/冷却）
    if (mods.critRate) {
      this._baseStats.critRate = (this._baseStats.critRate || 0) + mods.critRate;
    }
    if (mods.critMult && mods.critMult > 1.5) {
      this._baseStats.critMult = (this._baseStats.critMult || 1.5) + (mods.critMult - 1.5);
    }
    if (mods.defense) {
      this._baseStats.defense = (this._baseStats.defense || 0) + mods.defense;
    }
    if (mods.dodgeChance) {
      this._baseStats.dodgeChance = (this._baseStats.dodgeChance || 0) + mods.dodgeChance;
    }
    if (mods.bulletCount) {
      this._baseStats.bulletCount = (this._baseStats.bulletCount || 0) + mods.bulletCount;
    }
    if (mods.shieldAmount) {
      this._baseStats.shieldAmount = (this._baseStats.shieldAmount || 0) + mods.shieldAmount;
    }
    if (mods.shieldRegen) {
      this._baseStats.shieldRegen = (this._baseStats.shieldRegen || 0) + mods.shieldRegen;
    }
    if (mods.lifesteal) {
      this._baseStats.lifesteal = (this._baseStats.lifesteal || 0) + mods.lifesteal;
    }
    if (mods.cooldownReduction) {
      this._baseStats.cooldownReduction = (this._baseStats.cooldownReduction || 0) + mods.cooldownReduction;
    }

    // 立即重算并同步开局满血/满盾，避免帧末前血条滞后
    this._recalculateStats();
    this.hp = this.maxHp;
    if (this.maxShield > 0) this.shield = this.maxShield;
  }

  /**
   * 应用 UpgradeManager 的永久升级。
   * 仅应用基于属性的升级(attackPower, maxHp, moveSpeed)。
   * @param {Object} upgradeLevels - { upgradeId: level, ... }
   */
  applyPermanentUpgrades(upgradeLevels: any) {
    if (!upgradeLevels) return;

    var upgrades = (__deps().config).UPGRADES;
    var mods: any[] = [];

    // 攻击力: 每级 +10%
    if (upgradeLevels.attackPower > 0 && upgrades.attackPower.statMod) {
      mods.push(upgrades.attackPower.statMod(upgradeLevels.attackPower));
    }

    // 最大 HP: 每级 +15
    if (upgradeLevels.maxHp > 0 && upgrades.maxHp.statMod) {
      mods.push(upgrades.maxHp.statMod(upgradeLevels.maxHp));
    }

    // 移动速度: 每级 +5%
    if (upgradeLevels.moveSpeed > 0 && upgrades.moveSpeed.statMod) {
      mods.push(upgrades.moveSpeed.statMod(upgradeLevels.moveSpeed));
    }

    if (mods.length > 0) {
      this.applyStatModifiers(mods);
    }
  }

  // ====================================================================
  //  技能属性修正
  //  mods: { stat, op: 'multiply'|'add', value } 的数组
  // ====================================================================

  applyStatModifiers(mods: any) {
    if (!mods || !mods.length) return;

    for (var i = 0; i < mods.length; i++) {
      var mod = mods[i];
      if (!this._modifiers[mod.stat]) {
        this._modifiers[mod.stat] = [];
      }
      this._modifiers[mod.stat].push(mod);
    }

    this.requestRecalc();
  }

  /**
   * 添加单个修正并重新计算属性。
   * @param {Object} mod - { stat, op: 'multiply'|'add', value }
   */
  _addModifier(mod: any) {
    if (!mod) return;
    if (!this._modifiers[mod.stat]) {
      this._modifiers[mod.stat] = [];
    }
    this._modifiers[mod.stat].push(mod);
    this.requestRecalc();
  }

  /**
   * 移除特定修正并重新计算属性。
   * @param {Object} mod - 要移除的确切 mod 对象
   */
  _removeModifier(mod: any) {
    if (!mod || !this._modifiers[mod.stat]) return;
    var mods = this._modifiers[mod.stat];
    var idx = mods.indexOf(mod);
    if (idx !== -1) {
      mods.splice(idx, 1);
    }
    this.requestRecalc();
  }

  /**
   * 根据当前 HP 比例评估修正条件。
   * 支持的条件:
   *   'lowHp'  — HP 低于 30% 时激活
   *   'highHp' — HP 达到/超过 70% 时激活
   * 未知条件默认为 true 以向前兼容。
   * @param {string} condition
   * @param {number} hpRatio - 当前 hp / maxHp
   * @returns {boolean}
   */
  _conditionMet(condition: any, hpRatio: any) {
    if (condition === 'lowHp') return hpRatio < 0.3;
    if (condition === 'highHp') return hpRatio >= 0.7;
    if (condition === 'hpBelow50') return hpRatio < 0.5;
    if (condition === 'hpBelow25') return hpRatio < 0.25;
    if (condition === 'threeExclusive') {
      var sm = this._skillManager;
      if (!sm || !sm.acquiredSkills) return false;
      var excCount = 0;
      for (var k in sm.acquiredSkills) {
        if (sm.acquiredSkills[k] && sm.acquiredSkills[k] > 0) excCount++;
      }
      return excCount >= 3;
    }
    return true;
  }

  // ====================================================================
  //  属性重算 — dirty 标记 + 帧末单次执行
  //  热路径(takeDamage/heal/属性变更)只置 dirty,由帧末 flushRecalc()
  //  统一执行一次,避免同帧多次 Object.assign + 遍历全部 mods 的
  //  二次方开销(事件频率 × mods 数量)。
  // ====================================================================

  // 请求重算属性(仅置 dirty,实际重算延后到帧末 flushRecalc)。
  // 同帧多次调用只产生一次实际重算。
  requestRecalc() {
    this._recalcDirty = true;
  }

  // 帧末调用: 若本帧有挂起的重算请求,执行一次并清标记。
  // 由游戏主循环帧末(建议 main.js (__deps().game)._update 包装器开头)调用一次。
  flushRecalc() {
    if (!this._recalcDirty) return;
    this._recalcDirty = false;
    this._doRecalculateStats();
  }

  // 公开方法: 立即执行重算(保持旧语义 — skills.js 等外部调用方
  // 仍可同步调用,无需帧末等待)。若此前有挂起的请求,本次执行已覆盖,
  // 一并清标记,避免帧末重复重算。
  recalculateStats() {
    this._recalculateStats();
  }

  _recalculateStats() {
    this._recalcDirty = false;
    this._doRecalculateStats();
  }

  // 从 base + 修正重建 `this.stats`,然后更新派生属性
  _doRecalculateStats() {
    // 从基础属性的克隆开始
    var s = Object.assign({}, this._baseStats);

    // 当前 HP 比例,用于评估条件修正
    // (如 'lowHp' 被动仅在 HP 低于 30% 时生效)。
    var hpRatio = this.hp / Math.max(this.maxHp, 1);

    // 应用每个属性累积的修正
    for (var stat in this._modifiers) {
      if (!this._modifiers.hasOwnProperty(stat)) continue;
      var mods = this._modifiers[stat];
      var setVal;
      var multSum = 0;
      var addSum = 0;

      for (var i = 0; i < mods.length; i++) {
        var mod = mods[i];

        // 跳过条件当前未满足的修正
        if (mod.condition && !this._conditionMet(mod.condition, hpRatio)) continue;

        if (mod.op === 'multiply') {
          multSum += mod.value;
        } else if (mod.op === 'add') {
          addSum += mod.value;
        } else if (mod.op === 'conditional') {
          // 条件天赋(如狂怒攻击+25%、绝境护甲+40%)按属性语义并入乘区或加区
          if (stat === 'attack' || stat === 'speed' || stat === 'hp' || stat === 'attackSpeed') {
            multSum += mod.value;
          } else {
            addSum += mod.value;
          }
        } else if (mod.op === 'set') {
          // 'set' 替换基础值;最后一个生效
          setVal = mod.value;
        }
      }

      // 基础值 — 对 baseStats 中没有的属性回退为 0
      var base = (s[stat] !== undefined) ? s[stat] : 0;

      if (setVal !== undefined) {
        // 标志类属性(如 droneBlock/fireTrail)直接赋值;
        // 数字型 'set' 仍在 set 值之上累加乘/加。
        // 对象值(如 dodgeShockwave {damage,radius})原样保留。
        if (typeof setVal === 'boolean' || typeof setVal === 'object') {
          s[stat] = setVal;
        } else {
          s[stat] = setVal * (1 + multSum) + addSum;
        }
      } else {
        s[stat] = base * (1 + multSum) + addSum;
      }
    }

    // 护甲穿透属性(流派/天赋未设置时默认为 0)
    if (s.armorPenetration === undefined) {
      s.armorPenetration = 0;
    }

    // v3.5 修复：修复 0 || 0.05 假值回退漏洞并大幅收紧全局默认吸血（上限 0.8%）
    var _rawBaseLs = (__deps().config).BALANCE.PLAYER_BASE_LIFESTEAL;
    var baseLs = (typeof _rawBaseLs === 'number') ? Math.min(_rawBaseLs, 0.008) : 0.006;
    s.lifesteal = (s.lifesteal || 0) + baseLs;

    // 碰撞使用 hitRadius(hitboxRadius 的别名)
    this.hitRadius = this.hitboxRadius;

    // 发布计算后的属性供其他系统(武器、技能、UI)读取
    this.stats = s;

    // --- 从属性中抽取与玩家相关的数值 ---

    // HP — 钳制,使天赋不能将 maxHp/hp 变为负数
    var oldMaxHp = this.maxHp;
    var baseHp = (__deps().config).BALANCE.PLAYER_BASE_HP;
    var rawHp = (s.hp !== undefined) ? s.hp : baseHp;
    // 值 <= 3 视为乘数(如 0.85 = 基础 HP 的 85%)
    if (rawHp > 0 && rawHp <= 3) {
      rawHp = Math.floor(baseHp * rawHp);
    }
    this.maxHp = Math.max(30, Math.floor(rawHp));
    if (oldMaxHp > 0 && this.maxHp !== oldMaxHp) {
      var hpPct = Math.max(0, this.hp / oldMaxHp);
      this.hp = Math.floor(this.maxHp * hpPct);
    } else {
      this.hp = Math.max(0, Math.min(this.hp, this.maxHp));
    }
    // hp <= 0 保持不动: 已死亡的玩家不能在这里复活。
    // 复活完全由复活机制(reviveCount, revive token)处理。

    // 速度
    if (s.speed !== undefined) {
      this.speed = s.speed;
    } else {
      this.speed = (__deps().config).BALANCE.PLAYER_BASE_SPEED;
    }

    // 护盾
    if (s.shieldAmount !== undefined) {
      this.maxShield = s.shieldAmount;
    } else {
      this.maxShield = 0;
    }
    this.shield = Math.min(this.shield, this.maxShield);

    // 护盾回复
    this.shieldRegen = s.shieldRegen || 0;

    // 护盾计时器(护盾流 passive)
    this.shieldTimerAmount = s.shieldTimerAmount || 0;

    // 吸血光环 on-kill 治疗百分比(吸血光环)
    // s.vampireAuraOnKill 由 main.js handleEnemyKilled 直接从 stats 读取
  }

  // ====================================================================
  //  伤害 / 治疗
  // ====================================================================

  /**
   * 受到伤害。护盾先吸收,然后 HP。
   * 当 HP 减少时触发无敌帧。
   * @param {number} amount  原始伤害
   * @returns {boolean}      存活则为 true
   */
  takeDamage(amount: any) {
    if (this.invincibleTimer > 0) return true;
    if (amount <= 0) return this.hp > 0;

    var rawAmount = amount;
    var afterDefense = amount;
    var afterRedirect = amount;
    var afterCap = amount;
    var afterShield = amount;

    // v3.3 格挡天赋(def_2d: blockChance) — 概率完全格挡本次伤害
    if (this.stats.blockChance && this.stats.blockChance > 0 && Math.random() < Math.min(0.6, this.stats.blockChance)) {
      this.invincibleTimer = Math.max(this.invincibleTimer || 0, 350);
      if ((__deps().particles)) {
        (__deps().particles).damageNumber(this.x, this.y - 24, '🛡️ 格挡!', '#66ddff');
        (__deps().particles).spark(this.x, this.y);
      }
      return true;
    }

    // 反击流派: 防御减伤
    if (this.stats.defense && this.stats.defense > 0) {
      amount = Math.floor(amount * (1 - Math.min(this.stats.defense, 0.8))); // 上限 80%
    }
    afterDefense = amount;

    // 镜之流派: 伤害转移 - 几率将伤害转移走
    if (this.stats.damageRedirect && Math.random() < this.stats.damageRedirect) {
      amount = Math.floor(amount * 0.5); // 转移使伤害减半
      if ((__deps().particles)) {
        (__deps().particles).spark(this.x, this.y);
      }
    }
    afterRedirect = amount;

    // 暗影流派: 受击触发隐身(受到伤害时进入隐身)
    if (this.stats.stealthDuration && this.stats.stealthCooldown) {
      if (!this._stealthActive && this._stealthCooldownTimer <= 0) {
        this._stealthActive = true;
        this._stealthTimer = this.stats.stealthDuration;
        this._stealthCooldownTimer = this.stats.stealthCooldown;
        this._stealthDamageMult = this.stats.stealthDamageBonus || 1.5;
        if ((__deps().particles)) {
          (__deps().particles).damageNumber(this.x, this.y - 30, '🌑 隐身!', '#111166');
        }
      }
    }

    // 硬伤害上限: 单次命中不应超过最大 HP 的 40%。
    // 直接调用 takeDamage() 的敌人(爆炸、粘附、Boss
    // 反射等)会绕过 main.js playerTakeDamage() 中按敌人
    // 类型设的上限。此安全网防止这些路径造成巨额秒杀。
    var hardCap = Math.floor(this.maxHp * 0.4);
    if (amount > hardCap) amount = hardCap;
    afterCap = amount;

    var wasShieldActive = this.shield > 0;

    // 护盾先吸收伤害
    if (this.shield > 0) {
      var absorbed = Math.min(this.shield, amount);
      this.shield -= absorbed;
      amount -= absorbed;
      if (absorbed > 0 && typeof window !== 'undefined' && (window as any).CombatRecord && typeof (window as any).CombatRecord.recordMitigated === 'function') {
        (window as any).CombatRecord.recordMitigated(absorbed);
      }

      // v4.7 护盾破碎触感反馈（碎盾音效 + 轻顿帧 + 视觉飘字）
      if (this.shield <= 0 && wasShieldActive) {
        (__deps().particles).screenFlash('rgba(100,180,255,0.22)', 160);
        (__deps().particles).shieldBreak(this.x, this.y, this.factionColor);
        (__deps().particles).damageNumber(this.x, this.y - 28, '🛡️ 护盾破碎!', '#66ccff');
        if (typeof window !== 'undefined') {
          var _w = window as any;
          if (_w.audio && typeof _w.audio.playShatter === 'function') _w.audio.playShatter();
          if (_w.game && typeof _w.game.triggerHitstop === 'function') _w.game.triggerHitstop(28, 0.25);
        }
      }
    }
    afterShield = amount;

    // 剩余伤害作用于 HP（致命判定依次检查：金刚免死 lethalDodge → 圣盾护体 lethalBlock → 过载保命）
    if (amount > 0) {
      var _go = typeof window !== 'undefined' ? (window as any).grazeOverdrive : null;
      if (this.hp - amount <= 0 && this.stats.lethalDodge && Math.random() < Math.min(0.5, this.stats.lethalDodge)) {
        this.invincibleTimer = Math.max(this.invincibleTimer || 0, 1000);
        (__deps().particles).damageNumber(this.x, this.y - 26, '💎 金刚免死!', '#88ffff');
        (__deps().particles).screenFlash('rgba(130,255,255,0.22)', 180);
        if (typeof window !== 'undefined') {
          var _w1 = window as any;
          if (typeof _w1.__clearEnemyBulletsNear === 'function') _w1.__clearEnemyBulletsNear(this.x, this.y, 180);
          if (_w1.game && typeof _w1.game.triggerHitstop === 'function') _w1.game.triggerHitstop(40, 0.16);
          if (_w1.audio && typeof _w1.audio.playPhaseShift === 'function') _w1.audio.playPhaseShift();
          if (_w1.CombatRecord && typeof _w1.CombatRecord.recordMitigated === 'function') _w1.CombatRecord.recordMitigated(amount);
        }
      } else if (this.hp - amount <= 0 && this.stats.lethalBlock && (!this._lethalBlockCd || this._lethalBlockCd <= 0)) {
        this._lethalBlockCd = 60000;
        this.hp = Math.max(1, Math.floor(this.maxHp * 0.15));
        this.invincibleTimer = Math.max(this.invincibleTimer || 0, 1500);
        (__deps().particles).damageNumber(this.x, this.y - 28, '✨ 圣盾护体!', '#ffee66');
        (__deps().particles).screenFlash('rgba(255,235,120,0.28)', 220);
        if (typeof window !== 'undefined') {
          var _w2 = window as any;
          if (typeof _w2.__clearEnemyBulletsNear === 'function') _w2.__clearEnemyBulletsNear(this.x, this.y, 220);
          if (_w2.game && typeof _w2.game.triggerHitstop === 'function') _w2.game.triggerHitstop(48, 0.14);
          if (_w2.audio && typeof _w2.audio.playPhaseShift === 'function') _w2.audio.playPhaseShift();
          if (_w2.CombatRecord && typeof _w2.CombatRecord.recordMitigated === 'function') _w2.CombatRecord.recordMitigated(amount);
        }
      } else if (this.hp - amount <= 0 && _go && typeof _go.effects === 'function' && _go.effects().ready) {
        var durMult = (this.characterTrait && this.characterTrait.overdriveDurationMult) || 1;
        if (_go.tryOverdrive({ durationMult: durMult })) {
          this.hp = 1;
          this.invincibleTimer = Math.max(this.invincibleTimer || 0, 1200);
          (__deps().particles).damageNumber(this.x, this.y - 26, '⚡ 过载保命!', '#ffdd55');
          (__deps().particles).screenFlash('rgba(255,220,90,0.28)', 220);
          (__deps().game).addShake(7);
          if (typeof window !== 'undefined') {
            var _w3 = window as any;
            if (typeof _w3.__clearEnemyBulletsNear === 'function') _w3.__clearEnemyBulletsNear(this.x, this.y, 260);
            if (_w3.game && typeof _w3.game.triggerHitstop === 'function') _w3.game.triggerHitstop(52, 0.12);
            if (_w3.audio && typeof _w3.audio.playPhaseShift === 'function') _w3.audio.playPhaseShift();
            if (_w3.CombatRecord && typeof _w3.CombatRecord.recordMitigated === 'function') _w3.CombatRecord.recordMitigated(amount);
          }
        } else {
          this.hp -= amount;
          this.invincibleTimer = (__deps().config).BALANCE.PLAYER_INVINCIBLE_MS;
        }
      } else {
        this.hp -= amount;
        this.invincibleTimer = (__deps().config).BALANCE.PLAYER_INVINCIBLE_MS;

        // 伤害反馈效果
        (__deps().particles).damageNumber(this.x, this.y - 20, Math.round(amount), '#ff4444');
        (__deps().particles).screenFlash('rgba(255,50,50,0.15)', 120);
        (__deps().game).addShake(3);
      }
    } else if (rawAmount > 0 && wasShieldActive) {
      // 仅护盾命中仍需短暂无敌帧 — 否则激光 / 反射 / 血
      // 可能逐帧各扣 1 点护盾或 HP,命中之间无可见间隔。
      var shieldIFrame = (__deps().config).BALANCE.PLAYER_SHIELD_INVINCIBLE_MS || 300;
      this.invincibleTimer = Math.max(this.invincibleTimer, shieldIFrame);
    }

    // 调试日志: 追踪完整伤害管线
    if ((__deps().debug)) {
      console.log('DAMAGE:', {
        raw: rawAmount,
        afterDefense: afterDefense,
        afterRedirect: afterRedirect,
        afterCap: afterCap,
        afterShield: afterShield,
        finalHp: this.hp,
        invTimer: this.invincibleTimer,
        maxHp: this.maxHp,
        shield: this.shield
      });
    }

    // HP 变化 — 重新评估条件(如 lowHp)属性修正。
    // 仅在存活时重算: _doRecalculateStats 保留 hp(死亡时含 0)。
    if (this.hp > 0) {
      this.requestRecalc();
    }

    return this.hp > 0;
  }

  /**
   * 恢复 HP,上限为 maxHp。
   * @param {number} amount
   */
  heal(amount: any) {
    if (typeof amount !== 'number' || isNaN(amount) || amount <= 0) return;
    var before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    var actualHeal = this.hp - before;
    if (actualHeal > 0) {
      (__deps().particles).damageNumber(this.x, this.y - 20, '+' + Math.round(actualHeal), '#44ff44');
      (__deps().particles).healEffect(this.x, this.y);
      // HP 变化 — 重新评估条件(如 lowHp)属性修正
      this.requestRecalc();
    }
  }
}

