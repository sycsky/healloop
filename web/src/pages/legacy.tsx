import Settings from './Settings.js'

// 后续阶段才重做的页面：先套进新的外壳，样式由 .legacy 统一换成新配色

// 设置页不跟实时事件重拉：原来每来一个事件都会重置表单，没保存的修改会丢
export function SettingsPage() {
  return <div className="legacy"><Settings tick={0} /></div>
}
