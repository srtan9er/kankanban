import {Icon} from '../ui.tsx';
import type {IconName} from '../../webview/icons/Icon.tsx';
import {uiText} from './text.ts';

export type GitDiff={text:string;binary?:boolean;beforeImage?:string|null;afterImage?:string|null};
export function GitDiffView({diff}:{diff:GitDiff|null}){
 if(!diff)return <div className="git-empty-state"><GitIcon name="file"/><p>{uiText('extension/git.noFileSelected')}</p></div>;
 return <div className="git-diff-content">{diff.binary&&<p className="git-muted">{uiText('extension/git.binary')}</p>}
  {(diff.beforeImage||diff.afterImage)&&<div className="git-image-diff">{diff.beforeImage&&<figure><img src={diff.beforeImage} alt={uiText('extension/git.imageBefore')}/><figcaption>{uiText('extension/git.imageBefore')}</figcaption></figure>}{diff.afterImage&&<figure><img src={diff.afterImage} alt={uiText('extension/git.imageAfter')}/><figcaption>{uiText('extension/git.imageAfter')}</figcaption></figure>}</div>}
  {diff.text?<pre className="git-diff">{diff.text.split('\n').map((line,index)=><span key={index} className={line.startsWith('@@')?'git-diff-hunk':line.startsWith('+')&&!line.startsWith('+++')?'git-diff-added':line.startsWith('-')&&!line.startsWith('---')?'git-diff-removed':undefined}>{line}{'\n'}</span>)}</pre>:!diff.binary&&<p className="git-muted">{uiText('extension/git.diffEmpty')}</p>}
 </div>;
}
const gitGlyphs={repo:'gitRepo',branch:'gitBranch',sync:'gitSync',refresh:'refresh',more:'more',graph:'gitGraph',file:'file',close:'close',chevron:'chevronDown',compare:'compare'} as const satisfies Record<string,IconName>;
export function GitIcon({name}:{name:keyof typeof gitGlyphs}){return <Icon name={gitGlyphs[name]} className="git-icon" size={20}/>;}
