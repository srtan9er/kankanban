import messages from './zh-CN.json' with {type:'json'};
import {registerTextCatalog} from '../../i18n/text.ts';
registerTextCatalog('extension/minesweeper',messages);
export {uiText} from '../../i18n/text.ts';
