const marker='<meta name="ayn-staging-build" content="" />'
/** Stamp exactly the authorized staging source; never use a cache-bust query parameter as evidence. */
export function stampStagingBuild(html,sha) {
  if(!/^[a-f0-9]{40}$/.test(sha)||html.split(marker).length!==2)throw new Error('Invalid staging build label')
  return html.replace(marker, '<meta name="ayn-staging-build" content="'+sha+'" />')
}
