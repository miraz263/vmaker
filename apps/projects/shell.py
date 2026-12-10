from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from apps.users.views import CsrfExemptSessionAuthentication
from apps.users.models import AuditLog, WorkspaceMember, get_or_create_subscription
from apps.projects.models import Project
from apps.renderer.models import RenderJob
from apps.assets.models import CartoonAsset2D


PLATFORM_STUDIOS = [
    {
        "id": "graphic_design",
        "name": "Graphic Design Studio",
        "description": "High-DPI infinite canvas viewport with adaptive grid, rulers, artboards, and vector design foundation.",
        "icon": "📐",
        "category": "Design",
        "url": "/canvas/",
        "status": "active",
        "module": "M07",
    },
    {
        "id": "scientific_illustration",
        "name": "Scientific Illustration Studio",
        "description": "BioRender-inspired publication workspace with journal figure presets, scale bars, panel grids, and colorblind-safe bio vectors.",
        "icon": "🧬",
        "category": "Science",
        "url": "/scientific/",
        "status": "active",
        "module": "M17",
    },
    {
        "id": "diagram_studio",
        "name": "Diagram Studio",
        "description": "Smart snapping pathway connectors (Activation, Inhibition, Binding), orthogonal elbow routing, flowcharts, and mind maps.",
        "icon": "🔀",
        "category": "Design",
        "url": "/diagram/",
        "status": "active",
        "module": "M21",
    },
    {
        "id": "character_animation",
        "name": "Character Animation Studio",
        "description": "Modular vector puppet builder with rig pivots, outfits, expressions, accessories, and direct SVG export to 2D Animation Studio.",
        "icon": "🧑",
        "category": "Animation",
        "url": "/characters/",
        "status": "active",
        "module": "M25",
    },
    {
        "id": "animation_2d",
        "name": "2D Animation Studio",
        "description": "Scene-based 2D vector animation, motion paths, transitions, and 4K MP4 export.",
        "icon": "🎨",
        "category": "Animation",
        "url": "/studio/",
        "status": "active",
        "module": "M27",
    },
    {
        "id": "modeling_3d",
        "name": "3D Modeling Studio",
        "description": "Parametric mesh modeling, sculpting, and PBR material editing.",
        "icon": "🧊",
        "category": "3D",
        "url": None,
        "status": "coming_soon",
        "module": "M41",
    },
    {
        "id": "animation_3d",
        "name": "3D Animation Studio",
        "description": "Interactive Three.js skeletal .glb character staging and 3D video capture.",
        "icon": "🧸",
        "category": "3D",
        "url": "/studio-3d/",
        "status": "active",
        "module": "M40",
    },
    {
        "id": "video_editing",
        "name": "Video Editing Studio",
        "description": "Multi-track NLE timeline, audio waveforms, trimming, and effects.",
        "icon": "🎞️",
        "category": "Video",
        "url": None,
        "status": "coming_soon",
        "module": "M33",
    },
    {
        "id": "motion_graphics",
        "name": "Motion Graphics Studio",
        "description": "Kinetic typography, lower thirds, and animated vector callouts.",
        "icon": "✨",
        "category": "Video",
        "url": None,
        "status": "coming_soon",
        "module": "M37",
    },
    {
        "id": "ai_creation",
        "name": "AI Creation Studio",
        "description": "1-Click AI script writer, story-to-video, neural TTS, and Pixar 3D video.",
        "icon": "🤖",
        "category": "AI",
        "url": "/create/",
        "status": "active",
        "module": "M56",
    },
    {
        "id": "medical_viz",
        "name": "Medical Visualization Studio",
        "description": "Layered anatomical systems, clinical diagrams, and pathology figures.",
        "icon": "🩺",
        "category": "Science",
        "url": None,
        "status": "coming_soon",
        "module": "M49",
    },
    {
        "id": "chemistry_viz",
        "name": "Chemistry Visualization Studio",
        "description": "2D/3D molecular structures, SMILES/PDB viewers, and reaction pathways.",
        "icon": "⚗️",
        "category": "Science",
        "url": None,
        "status": "coming_soon",
        "module": "M50",
    },
    {
        "id": "data_viz",
        "name": "Data Visualization Studio",
        "description": "Data-bound charts, animated infographics, and interactive dashboards.",
        "icon": "📊",
        "category": "Data",
        "url": None,
        "status": "coming_soon",
        "module": "M51",
    },
    {
        "id": "presentation_studio",
        "name": "Presentation Studio",
        "description": "Animated slide decks, storytelling layouts, and presenter mode.",
        "icon": "📽️",
        "category": "Business",
        "url": None,
        "status": "coming_soon",
        "module": "M52",
    },
    {
        "id": "interactive_design",
        "name": "Interactive Design Studio",
        "description": "State-machine vector interactions and interactive web/Lottie runtimes.",
        "icon": "⚡",
        "category": "Interactive",
        "url": None,
        "status": "coming_soon",
        "module": "M53",
    },
]

STARTER_TEMPLATES = [
    {"id": "yt_thumbnail", "title": "YouTube Thumbnail (Bold)", "studio": "graphic_design", "dimensions": "1920x1080", "category": "Thumbnail", "icon": "🎬"},
    {"id": "social_poster", "title": "Social Media Promo Poster", "studio": "graphic_design", "dimensions": "1200x1200", "category": "Social", "icon": "📣"},
    {"id": "character_card", "title": "Character Showcase Card", "studio": "graphic_design", "dimensions": "1200x1200", "category": "Character", "icon": "🧑"},
    {"id": "insta_story", "title": "Reels / Story Poster (9:16)", "studio": "graphic_design", "dimensions": "1080x1920", "category": "Social", "icon": "📱"},
    {"id": "sci_infographic", "title": "Diagram & Infographic Slide", "studio": "graphic_design", "dimensions": "1920x1080", "category": "Diagram", "icon": "🧬"},
    {"id": "sci_signaling_pathway", "title": "Cell Signaling Pathway (Nature 2-Col)", "studio": "scientific_illustration", "dimensions": "2161x1400", "category": "Scientific", "icon": "🧪"},
    {"id": "sci_crispr_editing", "title": "CRISPR-Cas9 Graphical Abstract", "studio": "scientific_illustration", "dimensions": "1328x531", "category": "Scientific", "icon": "🧬"},
    {"id": "sci_elisa_protocol", "title": "ELISA Assay Workflow (Elsevier)", "studio": "scientific_illustration", "dimensions": "1654x1100", "category": "Scientific", "icon": "🧫"},
    {"id": "sci_prisma_flow", "title": "PRISMA Systematic Review Flowchart", "studio": "scientific_illustration", "dimensions": "1200x1600", "category": "Clinical", "icon": "📋"},
    {"id": "sci_nature_multipanel", "title": "Nature 3-Panel Journal Figure (A/B/C)", "studio": "scientific_illustration", "dimensions": "2161x1400", "category": "Journal Figure", "icon": "📄"},
    {"id": "business_slide", "title": "Presentation Title Slide", "studio": "graphic_design", "dimensions": "1920x1080", "category": "Presentation", "icon": "📽️"},
    {"id": "blank_16_9", "title": "Blank 16:9 Widescreen", "studio": "animation_2d", "dimensions": "1920x1080", "category": "Blank", "icon": "🎨"},
    {"id": "blank_9_16", "title": "Blank 9:16 Shorts / Reels", "studio": "animation_2d", "dimensions": "1080x1920", "category": "Blank", "icon": "📲"},
    {"id": "moral_story", "title": "Bangla Moral Story (Forest)", "studio": "ai_creation", "dimensions": "1920x1080", "category": "Storytelling", "icon": "🌳"},
    {"id": "school_lesson", "title": "Classroom Explainer (School)", "studio": "animation_2d", "dimensions": "1920x1080", "category": "Education", "icon": "🏫"},
    {"id": "dance_3d", "title": "3D Kids Dance Short", "studio": "animation_3d", "dimensions": "1080x1920", "category": "3D", "icon": "🧸"},
]

GRAPHIC_TEMPLATE_DOCS = {
    "yt_thumbnail": {
        "version": 1,
        "viewport": {"artboard": {"width": 1920, "height": 1080, "background": "#0f172a"}},
        "nodes": [
            {"id": "yt_bg_accent", "type": "ellipse", "name": "Glow Accent", "x": 1140, "y": -120, "width": 920, "height": 920, "fill": "#2563eb", "opacity": 0.35, "visible": True},
            {"id": "yt_badge", "type": "rect", "name": "NEW Badge", "x": 110, "y": 140, "width": 280, "height": 68, "fill": "#f59e0b", "visible": True},
            {"id": "yt_badge_txt", "type": "text", "name": "Badge Text", "x": 140, "y": 152, "width": 240, "height": 48, "fill": "#0f172a", "text": "NEW EPISODE", "fontSize": 32, "visible": True},
            {"id": "yt_title_1", "type": "text", "name": "Main Headline", "x": 110, "y": 260, "width": 1020, "height": 130, "fill": "#ffffff", "text": "CREATE AMAZING", "fontSize": 108, "visible": True},
            {"id": "yt_title_2", "type": "text", "name": "Highlight Line", "x": 110, "y": 395, "width": 1020, "height": 130, "fill": "#38bdf8", "text": "CARTOON VIDEOS", "fontSize": 108, "visible": True},
            {"id": "yt_sub", "type": "text", "name": "Subtitle", "x": 110, "y": 560, "width": 900, "height": 64, "fill": "#cbd5e1", "text": "100% Free Characters & AI Pictures • Step-by-Step", "fontSize": 36, "visible": True},
            {"id": "yt_char_frame", "type": "ellipse", "name": "Character Spotlight", "x": 1220, "y": 180, "width": 580, "height": 580, "fill": "#1e293b", "stroke": "#38bdf8", "strokeWidth": 10, "visible": True},
            {"id": "yt_char_hint", "type": "text", "name": "Character Hint", "x": 1310, "y": 445, "width": 420, "height": 54, "fill": "#94a3b8", "text": "Place Character Here", "fontSize": 34, "visible": True},
        ],
    },
    "social_poster": {
        "version": 1,
        "viewport": {"artboard": {"width": 1200, "height": 1200, "background": "#111827"}},
        "nodes": [
            {"id": "sp_top_bar", "type": "rect", "name": "Top Accent Bar", "x": 0, "y": 0, "width": 1200, "height": 22, "fill": "#3b82f6", "visible": True},
            {"id": "sp_circle", "type": "ellipse", "name": "Decorative Circle", "x": 680, "y": 640, "width": 620, "height": 620, "fill": "#1d4ed8", "opacity": 0.35, "visible": True},
            {"id": "sp_card", "type": "rect", "name": "Hero Card", "x": 90, "y": 110, "width": 1020, "height": 980, "fill": "#1e293b", "stroke": "#334155", "strokeWidth": 3, "visible": True},
            {"id": "sp_tag", "type": "text", "name": "Category Tag", "x": 150, "y": 175, "width": 480, "height": 48, "fill": "#60a5fa", "text": "SPECIAL ANNOUNCEMENT", "fontSize": 30, "visible": True},
            {"id": "sp_title", "type": "text", "name": "Poster Title", "x": 150, "y": 255, "width": 900, "height": 120, "fill": "#ffffff", "text": "Creative Visual Studio", "fontSize": 76, "visible": True},
            {"id": "sp_desc", "type": "text", "name": "Poster Copy", "x": 150, "y": 385, "width": 880, "height": 70, "fill": "#cbd5e1", "text": "Design posters, characters, and animated stories in minutes.", "fontSize": 32, "visible": True},
            {"id": "sp_cta", "type": "rect", "name": "CTA Button", "x": 150, "y": 900, "width": 340, "height": 84, "fill": "#3b82f6", "visible": True},
            {"id": "sp_cta_txt", "type": "text", "name": "CTA Label", "x": 205, "y": 922, "width": 240, "height": 44, "fill": "#ffffff", "text": "GET STARTED →", "fontSize": 30, "visible": True},
        ],
    },
    "character_card": {
        "version": 1,
        "viewport": {"artboard": {"width": 1200, "height": 1200, "background": "#f8fafc"}},
        "nodes": [
            {"id": "cc_outer", "type": "rect", "name": "Card Frame", "x": 80, "y": 80, "width": 1040, "height": 1040, "fill": "#ffffff", "stroke": "#cbd5e1", "strokeWidth": 4, "visible": True},
            {"id": "cc_banner", "type": "rect", "name": "Header Banner", "x": 80, "y": 80, "width": 1040, "height": 260, "fill": "#2563eb", "visible": True},
            {"id": "cc_avatar_bg", "type": "ellipse", "name": "Avatar Ring", "x": 390, "y": 170, "width": 420, "height": 420, "fill": "#e0f2fe", "stroke": "#ffffff", "strokeWidth": 14, "visible": True},
            {"id": "cc_name", "type": "text", "name": "Character Name", "x": 260, "y": 640, "width": 680, "height": 84, "fill": "#0f172a", "text": "HERO CHARACTER", "fontSize": 64, "visible": True},
            {"id": "cc_role", "type": "text", "name": "Role Subtitle", "x": 260, "y": 730, "width": 680, "height": 54, "fill": "#475569", "text": "Story Protagonist • Adventurer Class", "fontSize": 32, "visible": True},
            {"id": "cc_stat1", "type": "rect", "name": "Stat Box 1", "x": 160, "y": 840, "width": 260, "height": 170, "fill": "#f1f5f9", "stroke": "#e2e8f0", "strokeWidth": 2, "visible": True},
            {"id": "cc_stat2", "type": "rect", "name": "Stat Box 2", "x": 470, "y": 840, "width": 260, "height": 170, "fill": "#f1f5f9", "stroke": "#e2e8f0", "strokeWidth": 2, "visible": True},
            {"id": "cc_stat3", "type": "rect", "name": "Stat Box 3", "x": 780, "y": 840, "width": 260, "height": 170, "fill": "#f1f5f9", "stroke": "#e2e8f0", "strokeWidth": 2, "visible": True},
        ],
    },
    "insta_story": {
        "version": 1,
        "viewport": {"artboard": {"width": 1080, "height": 1920, "background": "#0f172a"}},
        "nodes": [
            {"id": "is_glow", "type": "ellipse", "name": "Top Glow", "x": -140, "y": -180, "width": 900, "height": 900, "fill": "#7c3aed", "opacity": 0.35, "visible": True},
            {"id": "is_title", "type": "text", "name": "Story Headline", "x": 90, "y": 210, "width": 900, "height": 120, "fill": "#ffffff", "text": "NEW STORY LIVE!", "fontSize": 88, "visible": True},
            {"id": "is_frame", "type": "rect", "name": "Visual Stage", "x": 90, "y": 420, "width": 900, "height": 1040, "fill": "#1e293b", "stroke": "#475569", "strokeWidth": 4, "visible": True},
            {"id": "is_cta", "type": "rect", "name": "Swipe CTA", "x": 240, "y": 1600, "width": 600, "height": 110, "fill": "#10b981", "visible": True},
            {"id": "is_cta_txt", "type": "text", "name": "CTA Text", "x": 355, "y": 1630, "width": 380, "height": 54, "fill": "#ffffff", "text": "WATCH NOW ▲", "fontSize": 42, "visible": True},
        ],
    },
    "sci_infographic": {
        "version": 1,
        "viewport": {"artboard": {"width": 1920, "height": 1080, "background": "#ffffff"}},
        "nodes": [
            {"id": "si_hdr", "type": "rect", "name": "Header Band", "x": 0, "y": 0, "width": 1920, "height": 140, "fill": "#0f172a", "visible": True},
            {"id": "si_title", "type": "text", "name": "Diagram Title", "x": 80, "y": 42, "width": 1200, "height": 68, "fill": "#ffffff", "text": "Process & Pathway Diagram", "fontSize": 52, "visible": True},
            {"id": "si_step1", "type": "rect", "name": "Stage 1 Box", "x": 110, "y": 260, "width": 480, "height": 620, "fill": "#eff6ff", "stroke": "#3b82f6", "strokeWidth": 4, "visible": True},
            {"id": "si_step2", "type": "rect", "name": "Stage 2 Box", "x": 720, "y": 260, "width": 480, "height": 620, "fill": "#ecfdf5", "stroke": "#10b981", "strokeWidth": 4, "visible": True},
            {"id": "si_step3", "type": "rect", "name": "Stage 3 Box", "x": 1330, "y": 260, "width": 480, "height": 620, "fill": "#fefce8", "stroke": "#f59e0b", "strokeWidth": 4, "visible": True},
            {"id": "si_lbl1", "type": "text", "name": "Stage 1 Title", "x": 150, "y": 300, "width": 400, "height": 54, "fill": "#1d4ed8", "text": "01. Input / Discovery", "fontSize": 36, "visible": True},
            {"id": "si_lbl2", "type": "text", "name": "Stage 2 Title", "x": 760, "y": 300, "width": 400, "height": 54, "fill": "#047857", "text": "02. Processing", "fontSize": 36, "visible": True},
            {"id": "si_lbl3", "type": "text", "name": "Stage 3 Title", "x": 1370, "y": 300, "width": 400, "height": 54, "fill": "#b45309", "text": "03. Publication Output", "fontSize": 36, "visible": True},
        ],
    },
    "business_slide": {
        "version": 1,
        "viewport": {"artboard": {"width": 1920, "height": 1080, "background": "#0b1120"}},
        "nodes": [
            {"id": "bs_bar", "type": "rect", "name": "Left Accent", "x": 0, "y": 0, "width": 42, "height": 1080, "fill": "#3b82f6", "visible": True},
            {"id": "bs_title", "type": "text", "name": "Deck Title", "x": 160, "y": 340, "width": 1400, "height": 120, "fill": "#ffffff", "text": "Unified Visual Creation Platform", "fontSize": 84, "visible": True},
            {"id": "bs_sub", "type": "text", "name": "Deck Subtitle", "x": 160, "y": 485, "width": 1200, "height": 64, "fill": "#94a3b8", "text": "Product Roadmap, Design System & Creative Studios Overview", "fontSize": 38, "visible": True},
            {"id": "bs_date", "type": "text", "name": "Footer Meta", "x": 160, "y": 920, "width": 700, "height": 48, "fill": "#64748b", "text": "StoryMotion Studio • 2026", "fontSize": 28, "visible": True},
        ],
    },
    "sci_signaling_pathway": {
        "version": 1,
        "viewport": {"artboard": {"width": 2161, "height": 1400, "background": "#ffffff"}},
        "nodes": [
            {"id": "sp_hdr", "type": "text", "name": "Figure Title", "x": 64, "y": 40, "width": 1600, "height": 64, "fill": "#0f172a", "text": "A   Receptor-Mediated MAPK Signaling Cascade", "fontSize": 46, "fontWeight": 800, "visible": True},
            {"id": "sp_mem", "type": "rect", "name": "Plasma Membrane Band", "x": 64, "y": 290, "width": 2030, "height": 54, "fill": "#dbeafe", "stroke": "#0072B2", "strokeWidth": 4, "visible": True},
            {"id": "sp_lig", "type": "ellipse", "name": "Extracellular Ligand", "x": 990, "y": 130, "width": 110, "height": 110, "fill": "#E69F00", "stroke": "#b45309", "strokeWidth": 4, "visible": True},
            {"id": "sp_rec", "type": "rect", "name": "RTK Receptor", "x": 985, "y": 250, "width": 120, "height": 170, "fill": "#009E73", "stroke": "#065f46", "strokeWidth": 4, "visible": True},
            {"id": "sp_k1", "type": "ellipse", "name": "RAF / MEK Kinase", "x": 945, "y": 540, "width": 200, "height": 110, "fill": "#56B4E9", "stroke": "#0072B2", "strokeWidth": 4, "visible": True},
            {"id": "sp_k2", "type": "ellipse", "name": "ERK1/2 Active", "x": 945, "y": 760, "width": 200, "height": 110, "fill": "#CC79A7", "stroke": "#86198f", "strokeWidth": 4, "visible": True},
            {"id": "sp_nuc", "type": "ellipse", "name": "Nucleus Envelope", "x": 640, "y": 980, "width": 820, "height": 340, "fill": "#f5d0fe", "stroke": "#CC79A7", "strokeWidth": 5, "visible": True},
            {"id": "sp_tx", "type": "text", "name": "Gene Transcription", "x": 790, "y": 1110, "width": 520, "height": 64, "fill": "#581c87", "text": "Target Gene Transcription (mRNA)", "fontSize": 34, "fontWeight": 700, "textAlign": "center", "visible": True},
        ],
    },
    "sci_crispr_editing": {
        "version": 1,
        "viewport": {"artboard": {"width": 1328, "height": 531, "background": "#ffffff"}},
        "nodes": [
            {"id": "cr_t", "type": "text", "name": "Graphical Abstract Title", "x": 40, "y": 24, "width": 1248, "height": 50, "fill": "#0f172a", "text": "CRISPR-Cas9 Targeted Genome Editing Workflow", "fontSize": 34, "fontWeight": 800, "textAlign": "center", "visible": True},
            {"id": "cr_s1", "type": "rect", "name": "1. Target Recognition", "x": 44, "y": 100, "width": 380, "height": 380, "fill": "#eff6ff", "stroke": "#0072B2", "strokeWidth": 3, "visible": True},
            {"id": "cr_s2", "type": "rect", "name": "2. Cas9 Double-Strand Break", "x": 474, "y": 100, "width": 380, "height": 380, "fill": "#fefce8", "stroke": "#E69F00", "strokeWidth": 3, "visible": True},
            {"id": "cr_s3", "type": "rect", "name": "3. HDR / NHEJ Repair", "x": 904, "y": 100, "width": 380, "height": 380, "fill": "#ecfdf5", "stroke": "#009E73", "strokeWidth": 3, "visible": True},
            {"id": "cr_l1", "type": "text", "name": "Step 1 Label", "x": 64, "y": 122, "width": 340, "height": 42, "fill": "#0072B2", "text": "1. gRNA Target Binding", "fontSize": 24, "fontWeight": 700, "textAlign": "center", "visible": True},
            {"id": "cr_l2", "type": "text", "name": "Step 2 Label", "x": 494, "y": 122, "width": 340, "height": 42, "fill": "#b45309", "text": "2. Cas9 DSB Cleavage", "fontSize": 24, "fontWeight": 700, "textAlign": "center", "visible": True},
            {"id": "cr_l3", "type": "text", "name": "Step 3 Label", "x": 924, "y": 122, "width": 340, "height": 42, "fill": "#047857", "text": "3. Precision Edit (HDR)", "fontSize": 24, "fontWeight": 700, "textAlign": "center", "visible": True},
        ],
    },
    "sci_elisa_protocol": {
        "version": 1,
        "viewport": {"artboard": {"width": 1654, "height": 1100, "background": "#ffffff"}},
        "nodes": [
            {"id": "el_hdr", "type": "text", "name": "ELISA Title", "x": 54, "y": 40, "width": 1400, "height": 64, "fill": "#0f172a", "text": "Sandwich ELISA Protocol (4-Stage Assay)", "fontSize": 44, "fontWeight": 800, "visible": True},
            {"id": "el_1", "type": "rect", "name": "1. Capture Antibody", "x": 54, "y": 160, "width": 356, "height": 760, "fill": "#f8fafc", "stroke": "#0072B2", "strokeWidth": 3, "visible": True},
            {"id": "el_2", "type": "rect", "name": "2. Sample Antigen", "x": 450, "y": 160, "width": 356, "height": 760, "fill": "#f8fafc", "stroke": "#009E73", "strokeWidth": 3, "visible": True},
            {"id": "el_3", "type": "rect", "name": "3. HRP Detection Ab", "x": 846, "y": 160, "width": 356, "height": 760, "fill": "#f8fafc", "stroke": "#E69F00", "strokeWidth": 3, "visible": True},
            {"id": "el_4", "type": "rect", "name": "4. TMB Readout (450 nm)", "x": 1242, "y": 160, "width": 356, "height": 760, "fill": "#f8fafc", "stroke": "#CC79A7", "strokeWidth": 3, "visible": True},
        ],
    },
    "sci_prisma_flow": {
        "version": 1,
        "viewport": {"artboard": {"width": 1200, "height": 1600, "background": "#ffffff"}},
        "nodes": [
            {"id": "pr_t", "type": "text", "name": "PRISMA Title", "x": 80, "y": 48, "width": 1040, "height": 60, "fill": "#0f172a", "text": "PRISMA 2020 Flow Diagram (Systematic Review)", "fontSize": 38, "fontWeight": 800, "textAlign": "center", "visible": True},
            {"id": "pr_b1", "type": "rect", "name": "Identification Box", "x": 220, "y": 160, "width": 760, "height": 220, "fill": "#eff6ff", "stroke": "#0072B2", "strokeWidth": 3, "visible": True},
            {"id": "pr_t1", "type": "text", "name": "Identification Text", "x": 250, "y": 210, "width": 700, "height": 120, "fill": "#0f172a", "text": "Records identified from PubMed / Embase\n(n = 1,240)", "fontSize": 28, "fontWeight": 600, "textAlign": "center", "visible": True},
            {"id": "pr_b2", "type": "rect", "name": "Screening Box", "x": 220, "y": 470, "width": 760, "height": 220, "fill": "#ecfdf5", "stroke": "#009E73", "strokeWidth": 3, "visible": True},
            {"id": "pr_t2", "type": "text", "name": "Screening Text", "x": 250, "y": 520, "width": 700, "height": 120, "fill": "#0f172a", "text": "Records screened after duplicates removed\n(n = 860)", "fontSize": 28, "fontWeight": 600, "textAlign": "center", "visible": True},
            {"id": "pr_b3", "type": "rect", "name": "Eligibility Box", "x": 220, "y": 780, "width": 760, "height": 220, "fill": "#fefce8", "stroke": "#E69F00", "strokeWidth": 3, "visible": True},
            {"id": "pr_t3", "type": "text", "name": "Eligibility Text", "x": 250, "y": 830, "width": 700, "height": 120, "fill": "#0f172a", "text": "Full-text articles assessed for eligibility\n(n = 112)", "fontSize": 28, "fontWeight": 600, "textAlign": "center", "visible": True},
            {"id": "pr_b4", "type": "rect", "name": "Included Box", "x": 220, "y": 1100, "width": 760, "height": 220, "fill": "#fdf2f8", "stroke": "#CC79A7", "strokeWidth": 4, "visible": True},
            {"id": "pr_t4", "type": "text", "name": "Included Text", "x": 250, "y": 1150, "width": 700, "height": 120, "fill": "#0f172a", "text": "Studies included in final meta-analysis\n(n = 28)", "fontSize": 28, "fontWeight": 700, "textAlign": "center", "visible": True},
        ],
    },
    "sci_nature_multipanel": {
        "version": 1,
        "viewport": {"artboard": {"width": 2161, "height": 1400, "background": "#ffffff"}},
        "nodes": [
            {"id": "nm_a", "type": "rect", "name": "Panel A Frame", "x": 48, "y": 48, "width": 1140, "height": 1190, "fill": "#f8fafc", "stroke": "#cbd5e1", "strokeWidth": 3, "visible": True},
            {"id": "nm_la", "type": "text", "name": "Panel A Label", "x": 68, "y": 64, "width": 64, "height": 64, "fill": "#0f172a", "text": "A", "fontSize": 48, "fontWeight": 800, "visible": True},
            {"id": "nm_b", "type": "rect", "name": "Panel B Frame", "x": 1220, "y": 48, "width": 890, "height": 580, "fill": "#f8fafc", "stroke": "#cbd5e1", "strokeWidth": 3, "visible": True},
            {"id": "nm_lb", "type": "text", "name": "Panel B Label", "x": 1240, "y": 64, "width": 64, "height": 64, "fill": "#0f172a", "text": "B", "fontSize": 48, "fontWeight": 800, "visible": True},
            {"id": "nm_c", "type": "rect", "name": "Panel C Frame", "x": 1220, "y": 658, "width": 890, "height": 580, "fill": "#f8fafc", "stroke": "#cbd5e1", "strokeWidth": 3, "visible": True},
            {"id": "nm_lc", "type": "text", "name": "Panel C Label", "x": 1240, "y": 674, "width": 64, "height": 64, "fill": "#0f172a", "text": "C", "fontSize": 48, "fontWeight": 800, "visible": True},
            {"id": "nm_cap", "type": "text", "name": "Figure Caption", "x": 48, "y": 1270, "width": 2060, "height": 80, "fill": "#334155", "text": "Figure 1. Multi-panel publication layout (Nature 2-Column, 183 mm). (A) Primary visual; (B–C) Supporting assays.", "fontSize": 24, "fontWeight": 400, "visible": True},
        ],
    },
}


class PlatformTemplateDetailAPIView(APIView):
    """GET /api/platform/templates/<template_id>/ — Returns starter template metadata + editable canvas_document."""
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request, template_id):
        tpl = next((t for t in STARTER_TEMPLATES if t["id"] == template_id), None)
        if not tpl:
            return Response({"error": "Template not found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(
            {
                **tpl,
                "canvas_document": GRAPHIC_TEMPLATE_DOCS.get(template_id),
            },
            status=status.HTTP_200_OK,
        )


class PlatformShellAPIView(APIView):
    """
    GET /api/platform/shell/
    M02 Application Shell bootstrap endpoint: returns user profile, workspaces,
    15 studios registry, starter templates, real activity history, storage stats,
    and real render notifications.
    """
    authentication_classes = [CsrfExemptSessionAuthentication]

    def get(self, request):
        studios = list(PLATFORM_STUDIOS)
        user_payload = {
            "authenticated": False,
            "username": None,
            "email": "",
            "first_name": "",
            "last_name": "",
            "is_staff": False,
            "subscription": None,
        }
        workspaces = []
        activity = []
        notifications = []

        if request.user.is_authenticated:
            sub = get_or_create_subscription(request.user)
            is_admin = bool(request.user.is_staff or request.user.is_superuser)
            user_payload = {
                "authenticated": True,
                "username": request.user.username,
                "email": request.user.email,
                "first_name": request.user.first_name,
                "last_name": request.user.last_name,
                "is_staff": is_admin,
                "subscription": sub.to_dict(),
            }
            memberships = list(WorkspaceMember.objects.select_related("workspace").filter(user=request.user))
            ws_ids = [m.workspace_id for m in memberships]
            workspaces = [
                {
                    "id": m.workspace.id,
                    "name": m.workspace.name,
                    "role": m.role,
                    "member_count": m.workspace.members.count(),
                    "project_count": m.workspace.projects.count(),
                    "can_edit": m.has_at_least("editor"),
                }
                for m in memberships
            ]
            proj_qs = Project.objects.filter(owner=request.user)
            shared_count = Project.objects.filter(workspace_id__in=ws_ids).exclude(owner=request.user).count() if ws_ids else 0
            asset_count = CartoonAsset2D.objects.filter(owner=request.user).count()
            recent_jobs = RenderJob.objects.select_related("project").filter(project__owner=request.user)[:8]
            for log in AuditLog.objects.filter(actor=request.user)[:6]:
                activity.append({
                    "type": "audit",
                    "text": f"{log.action}: {log.target}",
                    "created_at": log.created_at.isoformat(),
                })
        else:
            proj_qs = Project.objects.filter(owner__isnull=True, workspace__isnull=True)
            shared_count = 0
            asset_count = CartoonAsset2D.objects.filter(owner__isnull=True).count()
            recent_jobs = RenderJob.objects.select_related("project").filter(project__owner__isnull=True)[:6]

        for j in recent_jobs:
            activity.append({
                "type": "render",
                "text": f"Render {j.status} ({j.resolution}) — {j.project.title}",
                "created_at": j.created_at.isoformat(),
            })
            if j.status in ("COMPLETED", "FAILED"):
                notifications.append({
                    "id": str(j.id),
                    "level": "success" if j.status == "COMPLETED" else "error",
                    "message": f"{j.project.title}: {j.status} ({j.resolution})",
                    "created_at": j.created_at.isoformat(),
                })

        activity.sort(key=lambda x: x["created_at"], reverse=True)

        from vmaker.storage import compute_user_storage_bytes, is_s3_enabled
        used_bytes = compute_user_storage_bytes(request.user)
        storage = {
            "project_count": proj_qs.count(),
            "shared_project_count": shared_count,
            "asset_count": asset_count,
            "storage_used_bytes": used_bytes,
            "storage_used_mb": round(used_bytes / (1024 * 1024), 2),
            "storage_backend": "s3" if is_s3_enabled() else "local",
            "renders_used": user_payload["subscription"]["renders_used"] if user_payload["subscription"] else 0,
            "monthly_limit": user_payload["subscription"]["monthly_limit"] if user_payload["subscription"] else 3,
        }

        return Response(
            {
                "platform": "vmaker",
                "shell_version": "M02-2.0",
                "user": user_payload,
                "workspaces": workspaces,
                "studios": studios,
                "templates": STARTER_TEMPLATES,
                "activity": activity[:10],
                "notifications": notifications[:8],
                "storage": storage,
            },
            status=status.HTTP_200_OK,
        )
