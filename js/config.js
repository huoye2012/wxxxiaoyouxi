module.exports = Object.freeze({
  campaign: Object.freeze({
    tray: Object.freeze({base:5, sixAt:7, sevenAt:8}),
    segments: Object.freeze({firstLevel:61, fractions:Object.freeze([.25,.5,.75])}),
    assist: Object.freeze({fails:2, threeStars:3, bonus:1.5}),
    economy: Object.freeze({earlyThrough:10, earlyGems:3, tools:Object.freeze([20,16,10,10]), skipFactor:5}),
    cosmetics: Object.freeze([
      {id:'ant-jade',name:'青玉蚂蚁',kind:'ant',cost:30,ink:'#154e42'},
      {id:'frame-night',name:'夜空边框',kind:'frame',cost:45,ink:'#364465'}
    ])
  }),
  earlyCampaign: Object.freeze({
    last:60, colorBands:Object.freeze([[10,5],[60,6]]),
    pair:6, ice:16, lock:26, wrap:36, firstWrapRatio:.2, firstIceCount:4, controlsFrom:4,
    nearWinRatio:.05, nearWinBlocks:5,
    firstBoard:Object.freeze([
      '..........','.GKGGKGOG.','.GKKKKKGG.','.KKWWWWKK.','.KWKWWKWK.',
      '.KKWWKWWK.','.KKWWWWWK.','.GKKKKKGG.','.OGGGGOGO.','..........'
    ]),
    lessons:Object.freeze({
      pair:'连体色块要同时到首排，并留出两个空位',
      ice:'冰冻像素要搬两次，第一次只敲碎冰壳',
      lock:'先搬走钥匙和四周的方块，再打开上锁的列',
      wrap:'条纹包装先搬走，才会露出底下的像素'
    })
  }),
  ftue: Object.freeze({
    size:10, padding:1, colorRows:Object.freeze(['R','G','G','G','B','B']),
    seed:20261206, speed:2, revealMs:1500,
    albumAfter:3, socialAfter:10,
    steps:Object.freeze([0,1,2,4]),
    lines:Object.freeze(['点这一列，蚂蚁搬走同色像素','数字是还能搬几次，搬完就离开托盘','待消除区最多 5 格，堵满就输了','清空全部像素，画就完成'])
  }),
  stars: Object.freeze({parFactor:1.15,threeStar:0.9,popMs:180,rescueDeclineLimit:3,firstWinBuckets:Object.freeze([30,60,90,120])}),
  ads: Object.freeze({dailyCap:15, per5min:3, windowMs:300000, minGapMs:30000, rewardedStartAfter:3, doubleFirstLevel:4, timeoutMs:3500, fallbackRatio:.5, dailyFreeHints:1, rescuesPerRun:2, replayXp:1})
})
