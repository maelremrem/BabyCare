export interface NoticeFilter {muted:string[];quiet:boolean;from:string;to:string}
export const groups:string[]
export function validFilter(filter:unknown): filter is NoticeFilter
export function accepts(filter:NoticeFilter|undefined,type:string,date:Date):boolean
