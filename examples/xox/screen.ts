// XOX's screen: the board, and nothing else. Kampüse draws the players, the clock, the messages and the end around it. It decides
// nothing: a tap is sent as a move, the rules (rules.ts) judge it, and the next view shows what came of it.
import { connect } from '@kampuse/games-kit'
import type { View } from './rules'

const kampuse = await connect<View>()

const board = document.createElement('div')
board.className = 'k-board xox'
document.getElementById('app')!.append(board)

const cells = Array.from({ length: 9 }, (_, i) => {
  const cell = document.createElement('button')
  cell.setAttribute('aria-label', kampuse.t('Square {n}', { n: i + 1 }))
  cell.onclick = () => {
    if (kampuse.myTurn) kampuse.move({ cell: i })
  }
  board.append(cell)
  return cell
})

kampuse.on('view', ({ view, over }) => {
  view.cells.forEach((mark, i) => {
    const cell = cells[i]
    if (mark === null) cell.replaceChildren()
    else if (!cell.firstChild) {
      const piece = document.createElement('i')
      piece.className = mark === 0 ? 'x k-pop' : 'o k-pop'
      cell.append(piece)
      kampuse.sound('place')
    }
    cell.dataset.side = mark === null ? '' : String(mark)
    cell.className = `k-cell${view.line?.includes(i) ? ' won' : ''}${mark === null && kampuse.myTurn ? ' can' : ''}`
    cell.disabled = mark !== null || !!over
  })
})
