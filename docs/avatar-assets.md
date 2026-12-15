# Avatar assets

## 3D characters

The local GLBs are adaptations of [VALID avatars for glTF](https://github.com/c-frame/valid-avatars-glb/tree/c4719df7a2b60a96cc7f56d67e247674b68c4ea7), copyright 2022 Tiffany Do. The [MIT license](../apps/web/public/avatars/LICENSE.txt) ships with the models. Keep it with redistributed copies.

| Local model | Upstream GLB |
| --- | --- |
| mira.glb | Hispanic_F_2_Casual.glb |
| elias.glb | MENA_M_3_Casual.glb |
| jade.glb | Black_F_1_Casual.glb |
| kai.glb | Asian_M_3_Casual.glb |

The skeleton, mesh, UV layout, clothing and normal maps come from VALID. ImageGen refined each model's face and eye color texture using the top-left 1312 × 1168 region of its diffuse atlas as a reference. The result was blended back into the original atlas at the neckline and repacked as WebP inside the GLB. The exported meshes expose only the facial and dental morph targets used by the app. The `*-3d.webp` previews are front views rendered with Three.js. The studio backdrop is a flat photograph-style image.

### Fitting the heads

The [editable scenes](../assets/blender/) were built with Blender 5.3.1. Each scene includes the body, eyes, tear ducts, teeth, camera and light. The body has the original basis, a **Portrait fit** shape key and 32 expression keys. With the fit at 1, use the speech keys on the body to preview lip shapes. Drivers move the lower teeth. The front and profile images and base atlas are packed in each scene. The app adds skeletal animation, procedural hair, accessories, iris shading and clothing materials in Three.js. The [four-character preview](avatars-3d.webp) shows that renderer.

| Character | Blender scene | Front | Profile |
| --- | --- | --- | --- |
| Mira | [mira.blend](../assets/blender/mira.blend) | [Front](../apps/web/public/avatars/mira-front.webp) | [Profile](../apps/web/public/avatars/mira-profile.webp) |
| Elias | [elias.blend](../assets/blender/elias.blend) | [Front](../apps/web/public/avatars/elias-front.webp) | [Profile](../apps/web/public/avatars/elias-profile.webp) |
| Jade | [jade.blend](../assets/blender/jade.blend) | [Front](../apps/web/public/avatars/jade-front.webp) | [Profile](../apps/web/public/avatars/jade-profile.webp) |
| Kai | [kai.blend](../assets/blender/kai.blend) | [Front](../apps/web/public/avatars/kai-front.webp) | [Profile](../apps/web/public/avatars/kai-profile.webp) |

Run the following from the repository root with Blender on the path or set `BLENDER` to the executable. Passing a character name limits the operation to one model. Omit the names to process all four.

```sh
AVATAR_SCENE="$PWD/assets/blender" node apps/web/scripts/fit-head.mjs mira
node apps/web/scripts/bake-light.mjs mira
```

The first command replaces the selected GLB and writes a new Blender scene. Omit `AVATAR_SCENE` to update only the GLB. Keep manual edits in a separate file. The build always starts from the original mesh accessors stored in the GLB. Changes made to a saved Blender scene do not sync back automatically.

`landmarks.json` stores paired pixel landmarks for the original 540-pixel calibration view and each generated front portrait. The width is the approximate face width in portrait pixels. The profile entries give the eyelid position, the horizontal coordinates of the nose tip, lips and chin, and the chin height. The fit estimates scale, then adjusts the neutral jaw, cheeks, mouth and nose in millimetres. It limits changes near the eyes and teeth to preserve contact with those meshes. This is an approximate fit to generated views. Some shadows and smile lines are baked into the images and can remain visible during expressions.

The `_SURFACE` and `_PROFILE` attributes hold the front and side UVs, coverage and incident light estimates. The closed-eye pose gives the lids continuous texture during blinks. Each profile is shared between both temples. The image maps are loaded per avatar. The iris and wool textures are shared.

#### Front reference prompt

Using the reference image as the identity of this original fictional adult, create ONE unretouched high-definition professional 3D scan reference PHOTO of the same person. Portrait format 4:5, tight crop from top of the hair to just below the neck. Large face, front-facing exact mugshot, perfectly straight head vertical with no tilt, both ears visible. 135mm camera at eye level. BOTH EYES GENTLY CLOSED, serene with very subtle happy expression and lips touching. Natural bare skin and natural colored lips with fine creases, tiny variations of skin tone, individual fine hairs, high sharpness, pores, real, absolutely no retouching or smoothing. Soft broad daylight coming from the upper left and gentle fill on right, neutral tones. Same skin color and recognizable features. Keep hair pushed back away from face, no stray strands crossing skin, no glasses, no jewelry. Matte gray seamless backdrop. No labels or panels. This is a true photographic macro texture reference.

- **mira** Keep her loose dark messy updo, hazel eyelashes, dimples, natural scattered freckles, rosy cheeks, small natural imperfections and full brows. Lavender chunky knit turtleneck.
- **elias** Keep his gorgeous short curly hair, neat short beard and dark moustache. Cream T-shirt.
- **jade** Keep her dark warm complexion, beauty marks and natural tight curly hair tucked back from her face, terracotta shirt.
- **kai** Remove his glasses. Keep his black hair, charcoal shirt and slight stubble.

#### Profile reference prompt

Generate the exact same 3D scan reference PHOTO except in perfect true 90 degree profile with the nose pointing to the RIGHT edge of the frame. Same person, same identity, same closed eyes and lips, same hair, same proportions, same high quality very sharp texture. Ear visible. Full side of skull and neck visible. Keep vertical with no head tilt. Show only one eye, one eyebrow and one ear, absolutely side on. Same plain background and soft neutral lighting. No text. Square.

#### Iris prompt

A single perfectly centered circular human hazel brown iris pigment texture map for high fidelity 3D eye rendering. Square seamless white sclera background, one full iris perfectly circular filling 90% of the width, perfectly circular black pupil at exact center with diameter 32 percent of the iris. Hyperreal scientific macro scan of iris pigment surface with intricate uneven radial stroma fibers, crypts, subtle warm amber ring near central black pupil, earthy brown outer zone, darker brown limbal ring fading to ivory sclera at circumference. Very realistic anatomical complexity, soft natural contrasts, flat evenly lit diffuse albedo map. No baked highlights or reflections at all, no shadows, no eyelids, no eyelashes, no surrounding skin, no typography or graphic symbols.

#### Knit prompt

Create a photorealistic seamless square tiling PBR diffuse albedo material texture for a knitted sweater. Top down flatbed scanner view of a perfectly flat swatch filling every pixel, pale lavender heathered wool, beautiful clearly defined chunky ribbing rows of 2x2 knit, about 16 vertical ribs across the image. Visible individual vertical V stitches, realistic soft wool fibers and natural fine fuzz. Perfectly repeating fabric tile in both directions. No borders, no cut edges, no labels, no folds, no shadows or gradients. Bright even illumination from all directions.

### Lighting and motion

Each model has a `_BOUNCE` vertex attribute with indirect RGB light and ambient visibility. The offline bake uses 192 cosine-weighted rays per body vertex and three diffuse bounces in the neutral pose. After changing a model or its diffuse atlas, run `node apps/web/scripts/bake-light.mjs mira` from the repository root to update that GLB in place. Omit the character name to rebuild all four.

At runtime, `studio.ts` creates a high dynamic range environment and modifies Three.js materials for skin, eyes and the mouth interior. The primary lights, shadows, surface reflections and expressions are dynamic. The secondary bounce calculation stays fixed as the character moves. The skin shader approximates light scattering. `hair.ts` samples the scalp in the neutral pose and draws tapered strand ribbons on the head bone. `locks.ts` adds curved ribbons for curls, waves, the bun and loose sections. The lash roots interpolate between open and closed lid positions using landmarks specific to the VALID atlas.

The API retains VRM visemes and adds the original Piper phoneme to each frame. `articulation.ts` groups stress and length markers with the corresponding sounds, splits diphthongs and blends adjacent lip shapes. The 3D characters use ten speech poses plus a lip seal, with separate upper lip, lower lip and jaw controls. Cheek and eyelid movement follow vowel emphasis with a short delay. The original VRM and portrait modes still consume the five VRM shapes. The [Mira clip](mira.mp4) is a 30 fps render of the real rig, a short camera orbit and the local Amy voice. It runs for 129 frames including a pause at the end.

### Shared face texture prompt

Edit this UV diffuse texture map for a photorealistic 3D human model. It is an unwrapped atlas, the flattened face shape is intentional. Enhance realism ONLY via high frequency texture detail, to the level of a high-end photogrammetry skin scan. Preserve UV registration exactly. Do not normalize the proportions or change the positions, colors or shapes of the hair, eyebrows, closed eyelids, nostrils or closed mouth. Keep BOTH EYES CLOSED. Make the face photorealistic and lifelike with natural skin pores, fine creases, tiny natural freckles and subtle color variation, individual eyebrow hairs, highly detailed lashes, fine lip creases, soft rosy pigmentation at cheeks, natural under-eye details and very detailed hair strands. Preserve the skin tone and identity. The two circular eye UV patches at the top must remain exactly registered, with attractive, highly detailed natural brown irises with fine radial striations, round detailed pupils and bright white window catchlights. Maintain even diffuse illumination with no directional lighting or cast shadows. No text. Return exactly the same composition, same flattened wide proportions, same crop, same aspect ratio and boundaries, extremely high texture resolution.

### studio.webp

A single photorealistic photograph, square. This will be the distant indoor backdrop plate for a tightly framed video call portrait. Absolutely NO PEOPLE, no character. Everything is naturally very out of focus as if shot at f/1.2 with focal plane 80 cm from the lens, no sharp details anywhere. A cozy sophisticated minimal modern apartment office. Blurred vertical window with sheer cream curtains and diffuse soft daylight on the far left; a leafy green indoor plant near the left edge, warm taupe plaster wall in center, soft dark walnut shelving with a couple blurred books and an out-of-focus glowing amber orb table lamp on the right, a hint of warm sand colored sofa along bottom. Ceiling and floor both outside the shot. Straight on, seated eye-level camera, relaxed evening atmosphere with polished cinematic colors. Subdued exposure, soft creamy bokeh. No text or graphics, no borders, no people, no desk or foreground objects. The center stays very simple and warm neutral.

## 2D portraits

These original fictional characters and their shared expression sheet were created with the built-in ImageGen tool and encoded as WebP in `apps/web/public/avatars/`. The expression sheet used the four portrait images as references in the order listed below. All five images are 1254 pixels square. The coordinates in `apps/web/src/components/portrait.tsx` match these particular images. New generations require new registration points.

## Generation prompts

### mira.webp

Use case: photorealistic-natural. Generate a single square, cinematic, lifelike photograph for a conversational video avatar. Mira, a striking and approachable 29-year-old woman with olive skin, subtle freckles on her nose, warm hazel eyes, loosely tied up dark brown hair with soft wisps framing her face and tiny gold hoops. She wears a soft textured lavender lilac chunky knit crew neck sweater and delicate thin gold necklace. Background of a stylish apartment studio, creamy sunlit window on the left with sheer curtains, hints of a green plant, warm walnut shelving and a glowing amber globe lamp far to the right. Eye-level frontal chest-up portrait, centered head, sitting upright relaxed shoulders, facing camera directly, genuine small closed-lip smile, eyes engaged making direct eye contact with viewer. Leave 12 percent space above the entire head, eyes about 40 percent from top, face width about one third of the frame, shoulders fully visible. Natural candid high-end photography, soft directional window daylight, warm skin tones, realistic pores, individual fine hair, bright catchlights, soft shadows, shallow depth of field, dreamy bokeh. No airbrushing, no CGI, no headphones, no hands, no text, logo or interface.

### elias.webp

Use case: photorealistic-natural. Generate a single square, cinematic, lifelike photograph for a conversational video avatar. Elias, a friendly 34-year-old man with warm tan skin, short wavy dark brown hair and short neat stubble. He wears a textured cream shirt over a white tee. Sunlit earthy midcentury interior, wooden blinds, moss green sofa and hints of blurred greenery. Eye-level frontal chest-up portrait, centered head, sitting upright relaxed shoulders, facing camera directly, genuine small closed-lip smile, eyes engaged making direct eye contact with viewer. Leave 12 percent space above the entire head, eyes about 40 percent from top, face width about one third of the frame, shoulders fully visible. Natural candid high-end photography, soft directional window daylight, warm skin tones, realistic pores, individual fine hair, bright catchlights, soft shadows, shallow depth of field, dreamy bokeh. No airbrushing, no CGI, no headphones, no hands, no text, logo or interface.

### jade.webp

Use case: photorealistic-natural. Generate a single square, cinematic, lifelike photograph for a conversational video avatar. Jade, a friendly 30-year-old Black woman with dark skin, natural curly voluminous shoulder-length black hair, wearing a terracotta knit top and delicate hoop earrings. Soft afternoon light in a warm refined loft, pale walls, leafy green plant and blurred art. Eye-level frontal chest-up portrait, centered head, sitting upright relaxed shoulders, facing camera directly, genuine small closed-lip smile, eyes engaged making direct eye contact with viewer. Leave 12 percent space above the entire head, eyes about 40 percent from top, face width about one third of the frame, shoulders fully visible. Natural candid high-end photography, soft directional window daylight, warm skin tones, realistic pores, individual fine hair, bright catchlights, soft shadows, shallow depth of field, dreamy bokeh. No airbrushing, no CGI, no headphones, no hands, no text, logo or interface.

### kai.webp

Use case: photorealistic-natural. Generate a single square, cinematic, lifelike photograph for a conversational video avatar. Kai, a friendly 32-year-old East Asian man with short swept black hair, round thin silver glasses and charcoal overshirt over a white tee. Softly lit bright contemporary studio office, blurred large windows, warm wood and greenery. Eye-level frontal chest-up portrait, centered head, sitting upright relaxed shoulders, facing camera directly, genuine small closed-lip smile, eyes engaged making direct eye contact with viewer. Leave 12 percent space above the entire head, eyes about 40 percent from top, face width about one third of the frame, shoulders fully visible. Natural candid high-end photography, soft directional window daylight, warm skin tones, realistic pores, individual fine hair, bright catchlights, soft shadows, shallow depth of field, dreamy bokeh. No airbrushing, no CGI, no headphones, no hands, no text, logo or interface.

### expressions.webp

Create a photorealistic facial animation sprite sheet for these four fictional adult characters. Square contact sheet, strict 4 rows x 4 columns of exactly 16 same-size square photos. Absolutely no margins or labels or grid lines. Every cell is a tight close-up of just the central face from forehead to bottom of chin, filling the cell edge to edge, both eyes in frame. Each row is a SINGLE person duplicated four times in the exact same position and original angle matching their input, same identity, same skin color, texture, facial hair, accessories and lighting. Row 1 woman from image 1. Row 2 man with stubble from image 2. Row 3 Black woman from image 3. Row 4 East Asian man wearing glasses from image 4. In all four rows column one shows BOTH EYES CLOSED in gentle blink with relaxed smile. Column two has eyes open and says 'ah' with open mouth showing upper teeth and dark mouth interior, mid conversation. Column three has eyes open and is saying 'ooo' with rounded pursed O-shaped lips. Column four has eyes open and is saying 'ee' with lips slightly apart in a small smile showing both rows of teeth together. Natural candid spoken expressions, no exaggerated emotions. Do not write any text.
