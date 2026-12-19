// 英文复数：n 为 1 用单数，其余用复数。词典里的函数用它：
//   '{n} 个事件': (v) => plural(v.count ?? v.n, '{n} incident', '{n} incidents')
// 嵌元素的句子（tr）里 n 是 React 节点，所以先看另外传的 count。
export function plural(n: unknown, one: string, other: string): string {
  return Number(n) === 1 ? one : other
}
