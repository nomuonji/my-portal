'use strict';

// A compact, read-only view of the same tree used by /imakoko.
// Source records retain their dates and do not imply live execution.
function project(overview) {
  const tree=overview?.purposeTree;
  if (!Array.isArray(tree?.roots)) throw Error('全体イマココを取得できませんでした');
  function branchView(branch) {
    const entries=[];
    function walk(node,path) {
      const record=node.record;
      const paused=node.note==='保留・最終記録';
      if (node.current||paused) {
        entries.push({title:node.title,path,basis:paused?'保留・最終記録':node.basis||'記録上の現在地',
          source:record?{kind:record.kind,id:record.id,status:record.status}:null,
          freshness:record?.freshness||null});
      }
      for(const child of node.children||[])walk(child,[...path,node.title]);
    }
    for(const child of branch.children||[])walk(child,[]);
    return {title:branch.title,entries:entries.slice(0,3),remaining:Math.max(0,entries.length-3)};
  }
  return {generatedAt:overview.generatedAt,coverage:overview.coverage,warnings:overview.warnings||[],
    hierarchy:overview.hierarchy,freshness:overview.freshness,
    roots:tree.roots.map(root=>({id:root.id,title:root.title,branches:(root.children||[]).map(branchView)})),
    supplementaryCount:tree.supplementalCount||0, url:'https://my-portal-agent.netlify.app/imakoko'};
}
async function load() {
  return project(await require('./globalOverview').getOverview({includeTree:true}));
}
module.exports={project,load};
