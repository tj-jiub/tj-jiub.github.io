// 카드 배치: [칸 수(12칸 중), 줄 안의 순서, 그림 높이]
// 첫 카드는 크게, 나머지는 둘씩. 홀수로 남으면 마지막 줄만 셋
export function layout(count) {
  const rest = count - 1, sizes = count ? [[12, 0, 'min(56vw, 86svh)']] : []
  const triple = rest % 2 && rest > 1 ? 3 : 0
  const pairs = [[7, 5], [5, 7]]
  for (let i = 0; i < Math.floor((rest - triple) / 2); i++) pairs[i % 2].forEach((span, order) => sizes.push([span, order, 'min(28vw, 540px)']))
  if (triple) for (let order = 0; order < 3; order++) sizes.push([4, order, 'min(19vw, 360px)'])
  if (rest === 1) sizes.push([12, 0, 'min(56vw, 86svh)'])
  return sizes
}
