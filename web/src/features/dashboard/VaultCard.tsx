import { useState } from 'react';
import type { VaultItem } from '../../types/atrium';
import { VaultIcon } from '../../shared/components/Icons';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';

interface VaultCardProps {
  items: VaultItem[];
}

export function VaultCard({ items }: VaultCardProps) {
  const [activeItem, setActiveItem] = useState<VaultItem | null>(null);
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: Boolean(activeItem),
    onClose: () => setActiveItem(null),
  });

  return (
    <>
      <section className="card" aria-labelledby="vault-heading">
        <div className="card-header">
          <h2 id="vault-heading" className="card-title">
            Pinned Vault
          </h2>
          <span className="pill-neutral mono-num">{items.length}</span>
        </div>

        <div className="stack-sm">
          {items.map((item) => (
            <button
              key={item.id}
              id={`vault-item-${item.id}`}
              type="button"
              className="card-soft vault-row"
              onClick={() => setActiveItem(item)}
            >
              <span className="vault-icon">
                <VaultIcon />
              </span>
              <span className="vault-body">
                <span className="row-title">{item.title}</span>
                <span className="meta-text">
                  {item.format} · {item.updatedAt}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <dialog
        ref={dialogRef}
        className="atrium-dialog vault-dialog"
        aria-labelledby="vault-dialog-title"
        {...dialogProps}
        onClick={(e) => {
          if (e.target === dialogRef.current) {
            setActiveItem(null);
          }
        }}
      >
        {activeItem && (
          <>
            <DialogHeader
              titleId="vault-dialog-title"
              kicker={`VAULT · ${activeItem.format.toUpperCase()} · ${activeItem.updatedAt.toUpperCase()}`}
              title={activeItem.title}
              onClose={() => setActiveItem(null)}
              closeLabel="Close vault document"
            />
            <p className="meta-text vault-dialog-summary">{activeItem.summary}</p>
            <div className="vault-dialog-body">
              {activeItem.body.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
