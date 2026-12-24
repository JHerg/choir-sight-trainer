interface UpdateBannerProps {
  visible: boolean
  updating?: boolean
  onUpdate: () => void
  onDismiss: () => void
}

export function UpdateBanner({ visible, updating = false, onUpdate, onDismiss }: UpdateBannerProps) {
  if (!visible) return null
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <div className="update-banner-inner">
        <span>Neue Version verfügbar</span>
        <div className="update-banner-actions">
          <button type="button" className="update-action" disabled={updating} onClick={onUpdate}>
            {updating ? 'Aktualisiert …' : 'Aktualisieren'}
          </button>
          <button type="button" className="update-later" disabled={updating} onClick={onDismiss}>
            Später
          </button>
        </div>
      </div>
    </div>
  )
}
