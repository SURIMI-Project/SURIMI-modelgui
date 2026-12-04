import type { CSSProperties, ReactNode } from "react";
import { Dialog, Heading, Modal as AriaModal, ModalOverlay } from "react-aria-components";
import { FiX } from "react-icons/fi";
import Button from "../Button/Button";
import styles from "./Modal.module.css";

type Props = {
  appearance?: "default" | "marine";
  opened: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  size?: string | number;
  zIndex?: number;
  closeOnClickOutside?: boolean;
  closeOnEscape?: boolean;
  withCloseButton?: boolean;
  isCloseDisabled?: boolean;
  fullScreen?: boolean;
  bodyClassName?: string;
  compactHeader?: boolean;
};

export default function Modal({ appearance = "default", opened, onClose, title, children, size = "var(--layout-modal-max)", zIndex = 5000, closeOnClickOutside = true, closeOnEscape = true, withCloseButton = true, isCloseDisabled = false, fullScreen = false, bodyClassName, compactHeader = false }: Props) {
  return <ModalOverlay isOpen={opened} onOpenChange={open => { if (!open) onClose(); }} isDismissable={closeOnClickOutside} isKeyboardDismissDisabled={!closeOnEscape} className={styles.overlay} style={{ zIndex, padding: fullScreen ? 0 : undefined }}>
    <AriaModal className={`${styles.modal} ${fullScreen ? styles.fullScreen : ""} ${appearance === "marine" ? styles.marine : ""}`} style={{ "--modal-width": typeof size === "number" ? `${size}px` : size } as CSSProperties}>
      <Dialog className={styles.dialog} aria-label={title ? undefined : "Dialog"}>
        <header className={`${styles.header} ${compactHeader ? styles.compactHeader : ""}`}>
          {title ? <Heading slot="title" className={styles.title}>{title}</Heading> : <span />}
          {withCloseButton ? <Button variant="primary-outlined" iconOnly size="sm" className={styles.close} isDisabled={isCloseDisabled} aria-label="Close modal" onPress={onClose}><FiX aria-hidden="true" /></Button> : null}
        </header>
        <div className={`${styles.body} ${bodyClassName ?? ""}`}>{children}</div>
      </Dialog>
    </AriaModal>
  </ModalOverlay>;
}
