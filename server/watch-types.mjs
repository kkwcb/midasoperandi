// Shared by the renderer and the backend. Periods are seconds. No secrets
// or provider callbacks belong in this module.
export const types = {
  weather:{name:'Weather',icon:'weather',label:'City',sample:'Chicago, IL',every:[900,3600,21600,86400],
    about:'Track temperature, wind and the chance of rain.',source:'Open-Meteo · GeoNames',numeric:true},
  stock:{name:'Stocks',icon:'trade',label:'Ticker symbol',sample:'AAPL',every:[300,900,3600,21600],
    about:'Follow a stock or ETF and flag a price crossing.',source:'Yahoo Finance · Quotes may be delayed',numeric:true},
  bluesky:{name:'Bluesky',icon:'radio',label:'Public handle',sample:'@bsky.app',every:[300,900,3600,21600],
    about:'Listen for new original posts from a public account.',source:'Bluesky public feed'},
  x:{name:'X / Twitter',icon:'socialX',label:'Public handle',sample:'@NASA',every:[3600,21600,86400],
    about:'Check the latest public post. Requires your X API token.',source:'X API · Paid reads',usage:true},
  github:{name:'GitHub',icon:'repo',label:'Public repository',sample:'nodejs/node',every:[900,3600,21600,86400],
    about:'Follow releases and development on a public repository.',source:'GitHub public API'},
  npm:{name:'npm releases',icon:'cube',label:'Public package',sample:'react',every:[3600,21600,86400],
    about:'Track the stable version published under the latest tag.',source:'npm registry'},
  news:{name:'Hacker News',icon:'report',label:'Public search terms',sample:'robotics',every:[900,3600,21600,86400],
    about:'Watch a topic and see the three newest matching headlines.',source:'Hacker News via Algolia'},
  status:{name:'Service status',icon:'Watches',label:'Service',sample:'github',every:[300,900,3600,21600],
    about:'Catch outages and see when a service recovers.',source:'Public service status pages'},
  crypto:{name:'Crypto',icon:'coin',label:'Coin in USD',sample:'BTC',every:[300,900,3600,21600],
    about:'Follow a USD quote and the last 24 hours of volume.',source:'Coinbase Exchange · Quotes may be delayed',numeric:true},
  fx:{name:'Exchange rates',icon:'exchange',label:'Currency pair',sample:'EUR/USD',every:[21600,86400],
    about:'Track daily currency reference rates over the last month.',source:'ECB via Frankfurter',numeric:true},
  workspace:{name:'Workspace',icon:'folder',every:[60,300,900,3600],
    about:'Detect file changes in your team folder using metadata only.',source:'Local workspace'},
  brief:{name:'CEO briefing',icon:'crown',every:[3600,21600,86400],
    about:'Review daily completions, staffing and items needing attention.',source:'Local team records'},
  pulse:{name:'Team pulse',icon:'Standup',every:[15,60,300,900],
    about:'Track queues, running jobs and requests for approval.',source:'Local mission log'},
  reminder:{name:'Reminder',icon:'clock',label:'Remind me to',sample:'Review the overnight mission log',
    every:[60,300,900,1800,3600,7200,14400,21600,86400],
    about:'Ask an agent to remind you once or on a schedule. Keep Midas Operandi open.',source:'Local clock'},
  codex:{name:'Codex report',icon:'brain',label:'Read-only instructions',sample:'Review the team workspace. Summarize progress, blockers and the next three actions. Avoid credentials and private files.',
    every:[3600,21600,86400],about:'Have an agent write a recurring brief from your workspace.',source:'Codex CLI · Uses your plan',usage:true}
}
export const watchLabel=watch=>['pulse','workspace','codex','brief'].includes(watch.kind)
  ? types[watch.kind].name : ['bluesky','x'].includes(watch.kind)?'@'+watch.query:watch.query
export const frequency=seconds=>seconds<60?seconds+' sec':seconds<3600?seconds/60+' min':
  seconds===86400?'24 hr':seconds/3600+' hr'
