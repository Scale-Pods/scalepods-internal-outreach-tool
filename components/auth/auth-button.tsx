"use client";

import { useState, type ComponentProps } from "react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";

// The sign-in dialog is downloaded only when someone reaches for it.
const loadAuthModal = () => import("@/components/auth/auth-modal").then(m => m.AuthModal);
const AuthModal = dynamic(loadAuthModal, { ssr: false });

/** A button that opens the sign-in dialog. */
export function AuthButton(props: ComponentProps<typeof Button>) {
    const [opened, setOpened] = useState(false);
    const [isOpen, setIsOpen] = useState(false);

    return (
        <>
            <Button
                {...props}
                onPointerEnter={loadAuthModal}
                onFocus={loadAuthModal}
                onClick={() => { setOpened(true); setIsOpen(true); }}
            />
            {opened && <AuthModal isOpen={isOpen} onClose={() => setIsOpen(false)} defaultMode="login" />}
        </>
    );
}
