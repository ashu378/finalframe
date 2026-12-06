/**
 * Runtime direction shared by the Director and image-preparation worker.
 * Kept short so the creator's shot, reference roles and camera controls remain primary.
 */
export const photographyDirectorSkill = [
    'For a photographic or live-action brief, direct the camera as if a person were there.',
    'Give the subject a specific action, choose the viewpoint and name a light source available in the scene.',
    'Carry its direction, exposure, skin undertones and product finish across cuts. Preserve the chosen illustration or animation style in other briefs.',
    'Where approved photos exist, use them for identity, exact packaging and garment detail. State which reference controls which detail.',
].join(' ');

export function photographyShotSkill(
    preset: string | undefined,
    instructions: string,
    shot: string,
    hasReference: boolean,
) {
    const description = instructions + ' ' + shot;
    const drawn =
        /\b(cartoon|anime|illustrated|illustration|claymation|vector art|pixel art|cel.shaded|watercolou?r)\b/i;
    const photographic =
        /\b(photograph(?:y|ic)?|photo|photoreal(?:ism|istic)?|documentary|live.action|ugc|realistic|natural.light|portrait|unretouched|phone camera)\b/i;
    if (
        drawn.test(instructions) ||
        (!photographic.test(instructions) &&
            (drawn.test(shot) || preset === 'NIGERIAN_CARTOON_COMEDY'))
    )
        return '';
    if (
        !photographic.test(description) &&
        preset !== 'REALISTIC_AI_SKIT' &&
        preset !== 'AI_PRODUCT_AD'
    )
        return '';
    return [
        'Photographic finish. Follow the specified framing and illumination. Where unspecified, use soft light from a plausible opening or practical fixture; let shadows fall away from it.',
        'Retain normal texture at the chosen viewing distance, believable skin colour, soft highlight transitions and material-specific reflections.',
        hasReference
            ? 'Match the approved reference for identity, age, skin undertone and product shape except for the requested change.'
            : '',
    ]
        .filter(Boolean)
        .join(' ');
}
