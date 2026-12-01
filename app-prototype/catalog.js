/* Official Apple Music previews; no commercial recordings or practice charts are hosted. */
(function(global){
  'use strict';
  const artists = [
    {name:'薛之谦',alias:'Joker Xue',cover:'moon',genre:'抒情流行',songs:['演员','丑八怪','刚刚好']},
    {name:'王力宏',alias:'Leehom Wang',cover:'city',genre:'华语流行',songs:['唯一','大城小爱','改变自己']},
    {name:'周杰伦',alias:'Jay Chou JAY',cover:'sunset',genre:'华语流行',songs:['晴天','稻香','七里香']},
    {name:'Beyond',alias:'BEYOND 黄家驹',cover:'blue',genre:'经典摇滚',songs:['喜欢你','真的爱你','海阔天空']},
    {name:'陈奕迅',alias:'Eason Chan',cover:'neon',genre:'抒情流行',songs:['十年','好久不见','你的背包']},
    {name:'张韶涵',alias:'Angela Zhang',cover:'pulse',genre:'华语流行',songs:['隐形的翅膀','欧若拉','遗失的美好']}
  ];
  // Matched against Apple official song metadata and preview playback checked 2026-11-12.
  // These are official page/player links, not reusable audio assets or practice licenses.
  const officialPages = {
    "cn-1-1": "https://music.apple.com/cn/album/%E6%BC%94%E5%91%98/1787929823?i=1787929825",
    "cn-1-2": "https://music.apple.com/cn/album/%E4%B8%91%E5%85%AB%E6%80%AA/1788255148?i=1788255149",
    "cn-1-3": "https://music.apple.com/cn/album/%E5%88%9A%E5%88%9A%E5%A5%BD/1787929894?i=1787929902",
    "cn-2-1": "https://music.apple.com/cn/album/%E5%94%AF%E4%B8%80/312506816?i=312506885",
    "cn-2-2": "https://music.apple.com/cn/album/big-city-small-love/1134353291?i=1134353955",
    "cn-2-3": "https://music.apple.com/cn/album/change-me/1691044816?i=1691044818",
    "cn-3-1": "https://music.apple.com/cn/album/%E6%99%B4%E5%A4%A9/535824731?i=535824738",
    "cn-3-2": "https://music.apple.com/cn/album/%E7%A8%BB%E9%A6%99/1624000713?i=1624001324",
    "cn-3-3": "https://music.apple.com/cn/album/%E4%B8%83%E9%87%8C%E9%A6%99/536114662?i=536115195",
    "cn-4-1": "https://music.apple.com/cn/album/%E5%96%9C%E6%AC%A2%E4%BD%A0/1464503952?i=1464504124",
    "cn-4-2": "https://music.apple.com/cn/album/%E7%9C%9F%E7%9A%84%E7%88%B1%E5%A6%B3/1443301229?i=1443301425",
    "cn-4-3": "https://music.apple.com/cn/album/%E6%B5%B7%E9%97%8A%E5%A4%A9%E7%A9%BA/1722083311?i=1722083721",
    "cn-5-1": "https://music.apple.com/cn/album/%E5%8D%81%E5%B9%B4/542923554?i=542923776",
    "cn-5-2": "https://music.apple.com/cn/album/%E5%A5%BD%E4%B9%85%E4%B8%8D%E8%A6%8B/1443352354?i=1443352467",
    "cn-5-3": "https://music.apple.com/cn/album/%E4%BD%A0%E7%9A%84%E8%83%8C%E5%8C%85/667921627?i=667921992",
    "cn-6-1": "https://music.apple.com/cn/album/%E9%9A%B1%E5%BD%A2%E7%9A%84%E7%BF%85%E8%86%80/535741165?i=535741167",
    "cn-6-2": "https://music.apple.com/cn/album/%E6%AD%90%E8%8B%A5%E6%8B%89/535770126?i=535770131",
    "cn-6-3": "https://music.apple.com/cn/album/%E9%81%BA%E5%A4%B1%E7%9A%84%E7%BE%8E%E5%A5%BD/536111049?i=536111075"
};
  const songs=artists.flatMap((artist,index)=>artist.songs.map((title,i)=>{
    const id=`cn-${index+1}-${i+1}`;
    const officialUrl=officialPages[id];
    return {
      id,title,artist:artist.name,alias:artist.alias,
      cover:artist.cover,genre:artist.genre,status:officialUrl?'preview':'pending',
      sourceLabel:officialUrl?'官方试听':'选曲预览',bpm:null,level:null,
      desc:officialUrl?'在 Apple Music 官方播放器试听约 30 秒；本 App 尚未接入本曲的完整音源与跟练鼓谱。':'原唱音源与跟练鼓谱待接入。可以先收藏到想练清单。',
      ...(officialUrl?{officialUrl,embedUrl:officialUrl.replace('://music.apple.com/','://embed.music.apple.com/'),previewProvider:'Apple Music',previewSeconds:30}:{})
    };
  }));
  global.BeatCatalog={artists:artists.map(({songs,...artist})=>artist),songs};
})(window);
