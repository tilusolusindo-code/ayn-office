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
} as const

export type OfficeIconName=keyof typeof paths

export function OfficeIcon({name}:{name:OfficeIconName}) {
  return <svg className="office-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
