import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useRef, useState, type ReactElement, type ReactNode } from 'react'

interface BottomSheetProps {
  title: string
  trigger?: ReactElement
  open?: boolean
  onOpenChange?: (open:boolean)=>void
  children: ReactNode
}

export function BottomSheet({ title, trigger, children, open:controlled, onOpenChange }: BottomSheetProps) {
  const [local, setLocal] = useState(false)
  const open=controlled??local
  function setOpen(next:boolean) {
    setLocal(next)
    onOpenChange?.(next)
    if (!next) reset()
  }
  const start = useRef<number | null>(null)
  const [offset, setOffset] = useState(0)

  function reset() {
    start.current = null
    setOffset(0)
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="backdrop" />
        <Dialog.Content className="sheet" aria-describedby={undefined}
          style={{ translate: '0 ' + offset + 'px' }}>
          <div className="sheet-handle"
            onPointerDown={event => {
              event.currentTarget.setPointerCapture(event.pointerId)
              start.current = event.clientY
            }}
            onPointerMove={event => {
              if (start.current !== null) setOffset(Math.max(0, event.clientY - start.current))
            }}
            onPointerUp={event => {
              if (start.current !== null && event.clientY - start.current >= 64) setOpen(false)
              reset()
            }}
            onPointerCancel={reset}
          />
          <div className="flex items-center justify-between gap-4">
            <Dialog.Title className="font-editorial text-3xl">{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Schließen"><X /></Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
