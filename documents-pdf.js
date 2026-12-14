
"use strict";

window.OYA_PDF = (() => {

    const GOLD = [166, 132, 38];
    const BLACK = [25, 25, 25];
    const GREY = [110, 110, 110];

    const MARGIN = 18;
    const PAGE_WIDTH = 210;
    const PAGE_HEIGHT = 297;
    const CONTENT_WIDTH = 174;
    const BOTTOM = 275;

    async function generate(dossier) {

        if (!window.jspdf?.jsPDF) {
            throw new Error(
                "Module PDF indisponible."
            );
        }

        if (
            !dossier?.metadata ||
            !dossier?.content ||
            !dossier?.verified ||
            !dossier?.artist
        ) {
            throw new Error(
                "Dossier signé incomplet."
            );
        }

        const { metadata, content, verified, parent, artist } =
            dossier;

        if (
            !["approved", "completed", "archived"]
                .includes(metadata.status)
        ) {
            throw new Error(
                "Le dossier doit être validé avant export."
            );
        }

        const pdf = new window.jspdf.jsPDF({
            orientation: "portrait",
            unit: "mm",
            format: "a4",
            compress: true
        });

        pdf.setProperties({
            title: "OYA - Dossier de tatouage",
            subject: "Contrat et questionnaire de santé",
            author: "OYA - Open your Art",
            creator: "OYA Documents V1.5"
        });

        let y = MARGIN;

        const logo = await loadLogo();

        function header() {

            if (logo) {

                pdf.addImage(
                    logo,
                    "PNG",
                    18,
                    12,
                    20,
                    20
                );
            }

            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(15);
            pdf.setTextColor(...GOLD);

            pdf.text(
                "OYA - Open your Art",
                44,
                20
            );

            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(9);
            pdf.setTextColor(...GREY);

            pdf.text(
                "Dossier confidentiel",
                44,
                26
            );

            pdf.setDrawColor(...GOLD);
            pdf.setLineWidth(0.5);

            pdf.line(
                MARGIN,
                36,
                PAGE_WIDTH - MARGIN,
                36
            );

            y = 44;
        }

        function newPage() {
            pdf.addPage();
            header();
        }

        function ensureSpace(height) {

            if (y + height > BOTTOM) {
                newPage();
            }
        }

        function heading(text, size = 14) {

            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(size);

            const lines = pdf.splitTextToSize(
                normalize(text),
                CONTENT_WIDTH
            );

            const lineHeight = size * 0.45;

            ensureSpace(
                lines.length * lineHeight + 10
            );

            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(size);
            pdf.setTextColor(...GOLD);

            for (const line of lines) {
                pdf.text(line, MARGIN, y);
                y += lineHeight;
            }

            y += 4;
        }

        function paragraph(text, options = {}) {

            const size = options.size || 10;
            const bold = options.bold === true;
            const lineHeight = size * 0.46;

            function applyStyle() {

                pdf.setFont(
                    "helvetica",
                    bold ? "bold" : "normal"
                );

                pdf.setFontSize(size);

                pdf.setTextColor(
                    ...(options.color || BLACK)
                );
            }

            applyStyle();

            const lines = pdf.splitTextToSize(
                normalize(text),
                CONTENT_WIDTH
            );

            for (const line of lines) {

                ensureSpace(lineHeight + 2);

                applyStyle();

                pdf.text(
                    line,
                    MARGIN,
                    y
                );

                y += lineHeight;
            }

            y += options.spacing ?? 3;
        }

        function field(label, value) {

            paragraph(
                `${label} : ${value ?? "-"}`,
                { spacing: 1.5 }
            );
        }

        function separator() {

            ensureSpace(8);

            pdf.setDrawColor(215, 215, 215);
            pdf.setLineWidth(0.2);

            pdf.line(
                MARGIN,
                y,
                PAGE_WIDTH - MARGIN,
                y
            );

            y += 6;
        }

        function signature(
            title,
            image,
            signedAt
        ) {

            if (!validSignature(image)) {

                throw new Error(
                    "Signature invalide : " + title
                );
            }

            ensureSpace(53);

            heading(title, 11);

            const properties =
                pdf.getImageProperties(image);

            const ratio =
                properties.width /
                properties.height;

            const width = Math.min(
                85,
                30 * ratio
            );

            const height = width / ratio;

            pdf.setDrawColor(180, 180, 180);

            pdf.rect(
                MARGIN,
                y,
                90,
                32
            );

            pdf.addImage(
                image,
                "PNG",
                MARGIN + (90 - width) / 2,
                y + (32 - height) / 2,
                width,
                height
            );

            y += 37;

            field(
                "Signature enregistrée le",
                formatDate(signedAt)
            );

            y += 3;
        }

        header();

        // IDENTIFICATION

        heading("Dossier de prestation de tatouage", 17);

        if (content.test_mode === true) {

            paragraph(
                "DOCUMENT DE TEST - NON DESTINÉ À UNE PRESTATION RÉELLE",
                {
                    bold: true,
                    color: [160, 30, 30]
                }
            );
        }

        field("Référence", metadata.reference);

        field(
            "Type de prestation",
            metadata.source === "event"
                ? "Soirée / Événement"
                : "Salon"
        );

        field("Date", content.date);
        field("Lieu", content.prestation.venue);

        field(
            "Prix",
            formatPrice(content.prestation.price)
        );

        separator();

        heading("Identité du client");

        const identity = content.identity;

        field("Nom", identity.last_name);
        field("Prénom", identity.first_name);
        field("Adresse", identity.address);

        field(
            "Date de naissance",
            identity.birth_date
        );

        field("Téléphone", identity.phone);

        field(
            "Client mineur",
            content.minor ? "Oui" : "Non"
        );

        // CONTRAT

        newPage();

        heading("Contrat de prestation", 17);

        const contractBlocks =
            String(content.contract.text || "")
                .split(/\n\s*\n/);

        for (const block of contractBlocks) {

            if (!block.trim()) continue;

            const isArticle =
                /^\d+\.\s+[A-ZÀ-Ü ]+$/
                    .test(block.trim());

            if (isArticle) {

                heading(block.trim(), 11);

            } else {

                paragraph(block);
            }
        }

        separator();

        field(
            "Contrat accepté",
            content.contract.accepted
                ? "Oui"
                : "Non"
        );

        field(
            "Motif, emplacement et prix approuvés",
            content.contract.design_accepted
                ? "Oui"
                : "Non"
        );

        field(
            "Autorisation photographique",
            content.contract.photo_authorized
                ? "Oui"
                : "Non"
        );

        // QUESTIONNAIRE DE SANTE

        newPage();

        heading("Questionnaire de santé", 17);

        paragraph(
            "Informations confidentielles communiquées par le client avant la prestation.",
            { color: GREY }
        );

        for (const item of content.health) {

            ensureSpace(20);

            paragraph(
                item.question,
                {
                    bold: true,
                    spacing: 1
                }
            );

            field("Réponse", item.answer);

            if (item.details) {

                paragraph(
                    "Précisions : " + item.details
                );
            }

            separator();
        }

        // CONSENTEMENT ET SIGNATURES

        newPage();

        heading("Consentement et signatures", 17);

        paragraph(content.consent);

        field(
            "Consentement confirmé",
            content.consent_accepted
                ? "Oui"
                : "Non"
        );

        y += 6;

        signature(
            "Signature du client",
            verified.signature,
            verified.signedAt
        );

        signature(
            "Signature de la tatoueuse",
            artist.signature ??
                artist.encrypted_signature,
            artist.signed_at
        );

        heading("Traçabilité du dossier", 11);

        field(
            "Version du document",
            content.template_version
        );

        field(
            "Empreinte SHA-256 du contenu signé",
            verified.hash
        );

        field(
            "Statut lors de l'export",
            metadata.status
        );

        field(
            "Date de génération",
            formatDate(new Date().toISOString())
        );

        // AUTORISATION PARENTALE

        if (content.minor && !parent) {

            throw new Error(
                "Autorisation parentale manquante."
            );
        }

        if (parent) {

            newPage();

            heading("Autorisation parentale", 17);

            field(
                "Référence",
                metadata.reference
            );

            heading("Identité du mineur", 12);

            field(
                "Nom",
                parent.data.minor.last_name
            );

            field(
                "Prénom",
                parent.data.minor.first_name
            );

            field(
                "Date de naissance",
                parent.data.minor.birth_date
            );

            separator();

            heading("Représentant légal", 12);

            const representative =
                parent.data.representative;

            field("Nom", representative.last_name);
            field("Prénom", representative.first_name);
            field("Adresse", representative.address);
            field("Téléphone", representative.phone);
            field("Qualité", representative.role);

            field("Date", parent.data.date);
            field("Lieu", parent.data.venue);

            paragraph(parent.data.consent);

            field(
                "Autorisation confirmée",
                parent.data.consent_accepted
                    ? "Oui"
                    : "Non"
            );

            field(
                "Autorisation photographique",
                parent.data.photo_authorized
                    ? "Oui"
                    : "Non"
            );

            signature(
                "Signature du représentant légal",
                parent.signature,
                parent.signedAt
            );

            field(
                "Empreinte SHA-256",
                parent.hash
            );
        }

        // PIEDS DE PAGE

        const totalPages =
            pdf.internal.getNumberOfPages();

        for (let page = 1; page <= totalPages; page++) {

            pdf.setPage(page);

            pdf.setDrawColor(210, 210, 210);
            pdf.setLineWidth(0.2);

            pdf.line(
                MARGIN,
                281,
                PAGE_WIDTH - MARGIN,
                281
            );

            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(8);
            pdf.setTextColor(...GREY);

            pdf.text(
                "OYA - Document confidentiel",
                MARGIN,
                286
            );

            pdf.text(
                `${page} / ${totalPages}`,
                PAGE_WIDTH - MARGIN,
                286,
                { align: "right" }
            );

            pdf.setFontSize(7);

            pdf.text(
                String(metadata.reference),
                MARGIN,
                290
            );
        }

        const filename = [
            "OYA",
            safeFilename(identity.last_name),
            safeFilename(identity.first_name),
            safeFilename(content.date),
            safeFilename(metadata.reference)
        ].join("_") + ".pdf";

        return {
            pdf,
            filename,
            blob: pdf.output("blob"),
            arrayBuffer: pdf.output("arraybuffer")
        };
    }

    function normalize(value) {

        return String(value ?? "")
            .normalize("NFC")
            .replace(/[’‘]/g, "'")
            .replace(/[“”]/g, '"')
            .replace(/[–—]/g, "-")
            .replace(/…/g, "...")
            .replace(/\u00a0|\u202f/g, " ");
    }

    function safeFilename(value) {

        return String(value ?? "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .replace(/_+/g, "_")
            .slice(0, 100) || "INCONNU";
    }

    function validSignature(value) {

        return typeof value === "string" &&
            value.length <= 1000000 &&
            /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/
                .test(value);
    }

    function formatDate(value) {

        if (!value) return "-";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "-";
        }

        return new Intl.DateTimeFormat("fr-FR", {
            dateStyle: "short",
            timeStyle: "medium",
            timeZone: "Europe/Paris"
        }).format(date);
    }

    function formatPrice(value) {

        return new Intl.NumberFormat("fr-FR", {
            style: "currency",
            currency: "EUR"
        }).format(Number(value));
    }

    async function loadLogo() {

        try {

            const response = await fetch(
                "./logo-oya.png",
                { cache: "force-cache" }
            );

            if (!response.ok) return null;

            const blob = await response.blob();

            return await new Promise(
                (resolve, reject) => {

                    const reader = new FileReader();

                    reader.onload =
                        () => resolve(reader.result);

                    reader.onerror = reject;

                    reader.readAsDataURL(blob);
                }
            );

        } catch {
            return null;
        }
    }

    async function download(dossier) {

        const result = await generate(dossier);

        result.pdf.save(result.filename);

        return result.filename;
    }

    return Object.freeze({
        generate,
        download
    });

})();
