const paths = {
  home:'M3 10l9-7 9 7v11H3zM9 21v-7h6v7',
  calendar:'M4 5h16v16H4zM7 3v4m10-4v4M4 10h16',
  task:'M4 4h16v16H4zM8 12l3 3 5-6',
  approval:'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
  menu:'M4 6h16M4 12h16M4 18h16',
  bell:'M18 8a6 6 0 0 0-12 0c0 7-2 7-2 9h16c0-2-2-2-2-9M10 21h4',
  person:'M20 21c0-4-3-7-8-7s-8 3-8 7M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  wallet:'M3 7h18v13H3zM3 7V4h15m-3 10h6',
  folder:'M3 6h7l2 2h9v12H3z',
  screen:'M3 4h18v13H3zM8 21h8m-4-4v4',
  invite:'M3 5h18v14H3zM3 6l9 7 9-7',
  arrow:'M9 6l6 6-6 6',
  close:'M6 6l12 12M18 6L6 18',
  back:'m14 6-6 6 6 6',
  cashIn:'M18 6 6 18m0-8v8h8',
  cashOut:'M6 18 18 6m0 8V6h-8',
  plus:'M12 5v14M5 12h14',
  tune:'M4 7h16M4 12h16M4 17h16M8 5v4m7 1v4m-5 1v4',
  moon:'M20 14a8 8 0 0 1-10-10 8.5 8.5 0 1 0 10 10z',
  shield:'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  download:'M12 4v11m-4-4 4 4 4-4m-9 7h10',
  refresh:'M19 10a7 7 0 1 0 1 5m-1-9v4h-4',
  settings:'M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6zM12 3v3m0 12v3m9-9h-3M6 12H3m15-6-2 2M8 16l-2 2m12 0-2-2M8 8 6 6',
} as const

export type OfficeIconName=keyof typeof paths

export function OfficeIcon({name}:{name:OfficeIconName}) {
  return <svg className="office-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
