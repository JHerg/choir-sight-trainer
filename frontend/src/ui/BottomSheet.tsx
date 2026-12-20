import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useState, type ReactElement, type ReactNode } from 'react'

interface BottomSheetProps {
  title: string
  trigger?: ReactElement
  open?: boolean
  onOpenChange?: (open:boolean)=>void
  onClosed?: () => void
  children: ReactNode
}

export function BottomSheet({ title, trigger, children, open:controlled, onOpenChange, onClosed }: BottomSheetProps) {
  const [local, setLocal] = useState(false)
  const open=controlled??local
  function setOpen(next:boolean) {
    setLocal(next)
    onOpenChange?.(next)
    if (next) reset()
  }
  const [start, setStart] = useState<number | null>(null)
  const [offset, setOffset] = useState(0)

  function reset() {
    setStart(null)
    setOffset(0)
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="backdrop" />
        <Dialog.Content className="sheet" aria-describedby={undefined} onCloseAutoFocus={open ? undefined : onClosed}
          data-dragging={start !== null}
          style={{ transform: 'translateY(' + (open && start === null ? 0 : offset) + 'px)' }}>
          <div className="sheet-heading">
            <div className="sheet-handle"
              onPointerDown={event => {
                if (!event.isPrimary || event.button !== 0) return
                event.currentTarget.setPointerCapture(event.pointerId)
                setStart(event.clientY)
              }}
              onPointerMove={event => {
                if (event.isPrimary && start !== null) setOffset(Math.max(0, event.clientY - start))
              }}
              onPointerUp={event => {
                if (!event.isPrimary || start === null) return
                const distance = event.clientY - start
                setStart(null)
                if (distance >= 64) setOpen(false)
                else reset()
              }}
              onPointerCancel={reset}
            />
            <div className="sheet-title">
              <Dialog.Title className="font-editorial text-3xl">{title}</Dialog.Title>
              <Dialog.Close className="icon-button" aria-label="Schließen"><X /></Dialog.Close>
            </div>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
