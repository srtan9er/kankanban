import {useSyncExternalStore} from 'react';
import type {ExtensionViewProps} from '../../src/extensions/contracts.ts';
export default function CounterView({context}:ExtensionViewProps){
 const snapshot=useSyncExternalStore(context.subscribe,context.getSnapshot,context.getSnapshot);
 return <button onClick={()=>void context.invoke('increment')}>{String(snapshot.state?.value.count??0)}</button>;
}
