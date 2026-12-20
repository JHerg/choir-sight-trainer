import { expect,it,vi } from 'vitest'
import { delMany, setMany } from 'idb-keyval'
import { deletePiece, savePiece, type Piece } from '../src/storage/pieces'
vi.mock('idb-keyval',()=>({delMany:vi.fn(),setMany:vi.fn()}))
const piece:Piece={id:'sheet:one',xml:'<score/>',title:'Kanon',builtIn:false}
it('speichert Markierungen getrennt und löscht nur das gewählte Stück samt Einstellungen',async()=>{
  await savePiece(piece,[])
  expect(setMany).toHaveBeenCalledWith([['sheet:one',piece],['marks:sheet:one',[]]])
  await deletePiece(piece)
  expect(delMany).toHaveBeenCalledWith(['sheet:one','marks:sheet:one','choir-piece-v1:sheet:one'])
})
it('schützt Übungen und Demo auch bei direktem Aufruf',async()=>{
  vi.mocked(delMany).mockClear()
  for (const other of [{...piece,builtIn:true},{...piece,id:'demo:abend'},{...piece,id:undefined}])
    await expect(deletePiece(other)).rejects.toThrow()
  expect(delMany).not.toHaveBeenCalled()
})
