import config from './window-snap.json' with {type:'json'};
export const {defaultDistance:DEFAULT_SNAP_DISTANCE,minDistance:MIN_SNAP_DISTANCE,maxDistance:MAX_SNAP_DISTANCE}=config;
export const validSnapDistance=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=MIN_SNAP_DISTANCE&&value<=MAX_SNAP_DISTANCE;
export const savedSnapDistance=(value:unknown):number=>validSnapDistance(value)?value:DEFAULT_SNAP_DISTANCE;
