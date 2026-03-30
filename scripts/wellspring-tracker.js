export function registerWellspringHooks() {
    
    // 1. The Initiative Intercept
    Hooks.on("createChatMessage", async (message) => {
        if (message.flags.pf2e?.context?.type !== "initiative") return;
        console.log("PF2e Wellspring Automator | Initiative detected! Firing checks.");

        const actor = message.actor;
        if (!actor) return;

        const hasWellspring = actor.items.some(i => i.slug?.includes("wellspring") || i.name.includes("Wellspring"));
        if (!hasWellspring) {
            console.log(`PF2e Wellspring Automator | ${actor.name} does not have the Wellspring Dedication. Bailing.`);
            return;
        }

       const activePlayers = game.users.filter(u => u.active && !u.isGM && actor.testUserPermission(u, "OWNER"));
       const targetUserId = activePlayers.length > 0 ? activePlayers[0].id : game.users.find(u => u.active && u.isGM)?.id;

       if (game.user.id !== targetUserId) {
           console.log(`PF2e Wellspring Automator | Dialog routed to user ID: ${targetUserId}. This client is bailing.`);
           return;
       }

        console.log(`PF2e Wellspring Automator | All checks passed. Spawning dialog for ${actor.name}.`);
        promptWellspringCheck(actor);
    });

    // 2. The Temporal Round Tracker
    Hooks.on("updateCombat", async (combat, updateData) => {
        if (!updateData.round) return; 
    });

    // 3. The Daily Reset
    Hooks.on("pf2e.restForTheNight", async (actor) => {
        await actor.unsetFlag("pf2e-wellspring-automator", "dailyUses");
        await actor.unsetFlag("pf2e-wellspring-automator", "activeTempSlot");

        const surgesToDelete = actor.items.filter(i => i.name.startsWith("Surge ")).map(i => i.id);
        if (surgesToDelete.length > 0) {
            await actor.deleteEmbeddedDocuments("Item", surgesToDelete);
            console.log(`PF2e Wellspring Automator | Swept ${surgesToDelete.length} spent surges from ${actor.name}'s sheet.`);
        }
    });
}

// The Post-Combat Garbage Collector
Hooks.on("deleteCombat", async () => {
    for (const actor of game.actors) {
        const surges = actor.items.filter(i => i.flags["pf2e-wellspring-automator"]?.isSurgeSpell).map(i => i.id);
        if (surges.length > 0) {
            await actor.deleteEmbeddedDocuments("Item", surges);
            console.log(`PF2e Wellspring Automator | Swept ${surges.length} spent surges from ${actor.name}.`);
        }
    }
});

// ---------------------------------------------------------
// THE CASTER AUTO-BUFF INTERCEPTOR (Cases 14, 15, 18)
// ---------------------------------------------------------
Hooks.on("createChatMessage", async (message) => {
    // Only the person who actually cast the spell runs this
    if (game.user.id !== message.author.id) return;

    const actor = message.actor;
    if (!actor) return;

    // Dig into the hidden PF2e origin flags to fetch the spell manually
    let item = message.item;
    if (!item && message.flags?.pf2e?.origin?.uuid) {
        item = await fromUuid(message.flags.pf2e.origin.uuid);
    }
    
    if (!item || item.type !== "spell") return;
// --- THE WELLSPRING CHARGE CLEANSER ---
    // Safely consume the time bomb if they use the slot to cast a spell
    const castLevel = message.flags?.pf2e?.origin?.castLevel || item.system.level?.value;
    const chargeEffect = actor.items.find(i => 
        i.flags["pf2e-wellspring-automator"]?.isWellspringCharge && 
        i.flags["pf2e-wellspring-automator"]?.spellLevel === castLevel
    );

    if (chargeEffect && !item.isCantrip && !item.isFocusSpell && !item.isRitual) {
        console.log(`PF2e Wellspring Automator | ${actor.name} cleanly spent their Level ${castLevel} Wellspring Charge.`);

        // Revert the artificial 'max' slot bump we gave them (Foundry automatically deducts the 'value' when they cast)
        const entry = actor.spellcasting.find(e => e.isSpontaneous) || actor.spellcasting.contents[0];
        if (entry) {
            const currentMax = entry.system.slots[`slot${castLevel}`]?.max || 0;
            if (currentMax > 0) {
                await entry.update({ [`system.slots.slot${castLevel}.max`]: currentMax - 1 });
            }
        }

        // Defuse the bomb using our backdoor flag so it doesn't trigger a surge
        await chargeEffect.delete({ wellspringSpent: true });
        
        ui.notifications.info(`Wellspring Automator | ${actor.name} safely channeled their Level ${castLevel} surge!`);
    }
    // --- CASE 14: STRIKE UP THE BAND LOGIC ---
    if (item.name.includes("Strike up the Band")) {
        if (actor.items.some(i => i.name.includes("Strike up the Band (AURA)"))) return;

        const auraUuid = "Compendium.world.wellspring-surges.Item.xrAQaRStIAW0X53x";
        const auraItem = await fromUuid(auraUuid);

        if (auraItem) {
            const effectData = auraItem.toObject();
            effectData.system.duration = { value: 1, unit: "minutes", expiry: "turn-start" };
            
            await actor.createEmbeddedDocuments("Item", [effectData]);
            console.log(`Wellspring Automator | Heard the cast! Auto-applied Strike up the Band Aura to ${actor.name}`);
        }
    }

    // --- CASE 15: LIFE SAP LOGIC ---
    if (item.name.includes("Life Sap")) {
        if (actor.items.some(i => i.name.includes("Effect: Life Sap"))) return;

        const lifeSapUuid = "Compendium.world.wellspring-surges.Item.nZXyK9OB3kK1MosB";
        const wrapperItem = await fromUuid(lifeSapUuid);

        if (wrapperItem) {
            const effectData = wrapperItem.toObject();
            await actor.createEmbeddedDocuments("Item", [effectData]);
            console.log(`Wellspring Automator | Auto-applied Life Sap Wrapper to ${actor.name}`);
        }
    }

    // --- CASE 18: EMOTIONAL TURMOIL MASTER WRAPPER ---
    if (item.name.includes("Emotional Turmoil")) {
        if (actor.items.some(i => i.name === "Effect: Emotional Turmoil (Master)")) return;

        const masterWrapper = {
            name: "Effect: Emotional Turmoil (Master)",
            type: "effect",
            img: "systems/pf2e/icons/spells/paranoia.webp",
            system: {
                level: { value: item.system.level?.value || 1 },
                duration: { value: 1, unit: "minutes", expiry: "turn-start" },
                description: { value: "You are overwhelmed by surging emotions. The system will roll a flat check at the start of your turn." }
            }
        };
        
        await actor.createEmbeddedDocuments("Item", [masterWrapper]);
        console.log(`Wellspring Automator | Auto-applied Emotional Turmoil Master Wrapper to ${actor.name}`);
    }
    // // CASE 20: SPELL SURGE DIALOG //
    if (item.name.includes("Spell Surge")) {
        const maxLevel = item.system.level?.value || 1;
        let validSpells = [];
        
        // Sweep all of the mage's spellcasting entries
        const spellcastingEntries = actor.spellcasting?.contents || [];
        for (const entry of spellcastingEntries) {
            
            // The Bouncer: Skip Focus spell pools and Rituals entirely
            if (entry.isFocusPool || entry.isRitual) continue;

            const spells = entry.spells?.contents || [];
            
            for (const spell of spells) {
                // Secondary failsafe to catch standalone focus spells
                if (spell.isFocusSpell) continue;

                const baseLevel = spell.baseLevel;
                const actions = spell.system.time?.value;
                const validActions = ["1", "2", "3", "free", "reaction"];
                
                // Filter for correct level and action cost
                if (baseLevel <= maxLevel && validActions.includes(actions)) {
                    // Prevent duplicate entries if a spell exists in multiple lists
                    if (!validSpells.some(s => s.name === spell.name && s.baseLevel === baseLevel)) {
                        validSpells.push(spell);
                    }
                }
            }
        }

        if (validSpells.length === 0) {
            ui.notifications.warn(`${actor.name} has no valid spells to surge!`);
            return;
        }

        // Sort the list from highest level to lowest, then alphabetically
        validSpells.sort((a, b) => b.baseLevel - a.baseLevel || a.name.localeCompare(b.name));

        // Build the dropdown HTML
        let optionsHtml = "";
        for (const spell of validSpells) {
            optionsHtml += `<option value="${spell.id}">Level ${spell.baseLevel} - ${spell.name}</option>`;
        }

        // Spawn the UI
        new Dialog({
            title: "Spell Surge Selection",
            content: `
                <div style="margin-bottom: 10px; text-align: center;">
                    <p>Select a spell to cast immediately (Max Level ${maxLevel}).</p>
                </div>
                <form>
                    <div class="form-group" style="margin-bottom: 15px;">
                        <label><strong>Spell:</strong></label>
                        <select id="surge-spell-choice" style="width: 100%; padding: 4px;">${optionsHtml}</select>
                    </div>
                </form>
            `,
            buttons: {
                cast: {
                    icon: "<i class='fas fa-magic'></i>",
                    label: "Cast Spell",
                    callback: async (html) => {
                        const spellId = html.find("#surge-spell-choice").val();
                        const chosenSpell = actor.items.get(spellId);
                        
                        if (chosenSpell) {
                            const entry = chosenSpell.spellcasting;
                            const castLevel = chosenSpell.baseLevel;

                            // THE TAX MAN: Consume the appropriate slot
                            if (entry && !chosenSpell.isCantrip) {
                                if (entry.isSpontaneous || entry.isInnate) {
                                    let currentSlots = entry.system.slots[`slot${castLevel}`].value;
                                    if (currentSlots > 0) {
                                        await entry.update({ [`system.slots.slot${castLevel}.value`]: currentSlots - 1 });
                                    } else {
                                        return ui.notifications.warn(`Not enough level ${castLevel} slots to cast ${chosenSpell.name}!`);
                                    }
                                } else if (entry.isPrepared) {
                                    const preparedSlots = entry.system.slots[`slot${castLevel}`].prepared;
                                    let slotIndex = Object.entries(preparedSlots).find(([i, slot]) => slot.id === chosenSpell.id && !slot.expended)?.[0];
                                    
                                    if (slotIndex !== undefined) {
                                        await entry.setSlotExpendedState(castLevel, Number(slotIndex), true);
                                    } else {
                                        return ui.notifications.warn(`No prepared, unexpended slots of ${chosenSpell.name} found!`);
                                    }
                                }
                            }

                            // Programmatically click the "Cast" button on the chosen spell
                            await chosenSpell.toMessage();
                            console.log(`Wellspring Automator | ${actor.name} surged and cast ${chosenSpell.name}!`);
                        }
                    }
                }
            },
            default: "cast"
        }).render(true);
    }
});

// The Unified Deletion Listener (Traffic Controller)
Hooks.on("deleteItem", async (item, options, userId) => {
    const actor = item.parent;
    if (!actor) return;

    // --- SUB-ROUTINE: Trinket Squall Anchor ---
    if (game.user.isGM && item.flags["pf2e-wellspring-automator"]?.isSquallAnchor) {
        const templateId = item.flags["pf2e-wellspring-automator"].templateId;
        if (templateId) {
            const template = canvas.scene.templates.get(templateId);
            if (template) await template.delete();
        }

        for (const token of canvas.tokens.placeables) {
            const tActor = token.actor;
            if (!tActor) continue;
            
            const toDelete = tActor.items.filter(i => 
                i.flags["pf2e-wellspring-automator"]?.isGlobalSquallTracker || 
                i.flags["pf2e-wellspring-automator"]?.isTrinketSquallConcealment
            ).map(i => i.id);
            
            if (toDelete.length > 0) await tActor.deleteEmbeddedDocuments("Item", toDelete);
        }
        ui.notifications.info(`Wellspring Automator | Trinket Squall expired. All trackers and concealment removed.`);
    }

    // --- SUB-ROUTINE: The Time Bomb Detonator ---
    if (game.user.id === userId && item.type === "effect") {
        if (item.flags["pf2e-wellspring-automator"]?.isWellspringCharge && !options.wellspringSpent) {
            console.log("PF2e Wellspring Automator | Time bomb expired! Detonating surge.");
            const spellLevel = item.flags["pf2e-wellspring-automator"].spellLevel;
            
            const entry = actor.spellcasting.find(e => e.isSpontaneous) || actor.spellcasting.contents[0];
            if (entry) {
                const currentMax = entry.system.slots[`slot${spellLevel}`].max;
                const currentValue = entry.system.slots[`slot${spellLevel}`].value;
                await entry.update({ 
                    [`system.slots.slot${spellLevel}.max`]: currentMax - 1,
                    [`system.slots.slot${spellLevel}.value`]: Math.max(0, currentValue - 1)
                });
            }
            
            const { generateSurge } = await import('./surge-generator.js');
            generateSurge(actor, spellLevel);
        }
    }
});

export async function promptWellspringCheck(actor) {
    const hasActiveSlot = actor.getFlag("pf2e-wellspring-automator", "activeTempSlot");

    if (hasActiveSlot) {
        ui.notifications.warn(`${actor.name} already has an active Wellspring slot. Automatic failure!`);
        const { generateSurge } = await import('./surge-generator.js');
        return generateSurge(actor);
    }

    const dialogContent = `
        <div style="text-align: center; margin-bottom: 12px; font-size: 1.1em;">
            <p>The stress of the encounter pulls at your magic.</p>
            <p><strong>Attempt a DC 6 flat check to control the Wellspring.</strong></p>
        </div>
    `;

    new Dialog({
        title: "Wellspring Magic Trigger",
        content: dialogContent,
        buttons: {
            roll: {
                icon: '<i class="fas fa-dice-d20"></i>',
                label: "Roll Flat Check",
                callback: async () => {
                    const roll = await new Roll("1d20").evaluate({ async: true });
                    const chatMsg = await roll.toMessage({
                        speaker: ChatMessage.getSpeaker({ actor: actor }),
                        flavor: "<span style='color: #8a2be2; font-weight: bold;'>Wellspring Flat Check (DC 6)</span>"
                    });

                    if (game.dice3d) {
                        await game.dice3d.waitFor3DAnimationByMessageID(chatMsg.id);
                    } else {
                        await new Promise(r => setTimeout(r, 2000));
                    }

                    const result = roll.total;
                    
                    if (result === 20 || result >= 16) {
                        console.log("PF2e Wellspring Automator | Critical Success!");
                        await grantTemporarySlot(actor, true); 
                    } else if (result >= 6) {
                        console.log("PF2e Wellspring Automator | Success!");
                        await grantTemporarySlot(actor, false); 
                    } else {
                        console.log("PF2e Wellspring Automator | Failure! Surge incoming.");
                        await triggerSurgeGenerator(actor);
                    }
                }
            },
            skip: {
                icon: '<i class="fas fa-times"></i>',
                label: "Skip / Trivial",
                callback: () => console.log("PF2e Wellspring Automator | Prompt bypassed by user.")
            }
        },
        default: "roll"
    }).render(true);
}

function getMaxSpellLevel(actor) {
    let maxLevel = 0;
    const entries = actor.spellcasting?.contents || Object.values(actor.spellcasting || {});
    if (entries.length > 0) {
        for (const entry of entries) {
            if (entry.highestLevel > maxLevel) maxLevel = entry.highestLevel;
        }
    }
    if (maxLevel === 0) {
        actor.items.forEach(item => {
            if (item.type === "spellcastingEntry") {
                const level = item.system.maxSpellLevel || item.system.highestLevel || 0;
                if (level > maxLevel) maxLevel = level;
            }
        });
    }
    return maxLevel === 0 ? Math.ceil((actor.system.details.level.value || 1) / 2) : maxLevel;
}

async function grantTemporarySlot(actor, isCrit) {
    let dailyUses = actor.getFlag("pf2e-wellspring-automator", "dailyUses") || 0;
    
    // Check if the mage has the specific dedication feat that uncaps the limit
    const hasDedication = actor.items.some(i => 
        i.name.includes("Wellspring Mage Dedication") || 
        i.slug === "wellspring-mage-dedication"
    );

    // Only block the slot if they hit the cap AND don't have the dedication
    if (dailyUses >= 2 && !hasDedication) {
        ui.notifications.warn(`${actor.name} has already gained two temporary slots today. The wellspring is dry.`);
        return;
    }

    const maxLevel = getMaxSpellLevel(actor);
    const durationRounds = isCrit ? 10 : 3;

    if (isCrit) {
        let optionsHtml = "";
        for (let i = 1; i <= maxLevel; i++) {
            optionsHtml += `<option value="${i}">Level ${i}</option>`;
        }

        new Dialog({
            title: "Wellspring Critical Success",
            content: `
                <div style="margin-bottom: 10px;">Your magic peaks! Choose a temporary spell slot level. It will detonate in 1 minute (10 rounds) if left unspent.</div>
                <form>
                    <div class="form-group" style="margin-bottom: 10px;">
                        <label><strong>Spell Level:</strong></label>
                        <select id="spell-level-choice">${optionsHtml}</select>
                    </div>
                </form>
            `,
            buttons: {
                charge: {
                    icon: "<i class='fas fa-bolt'></i>",
                    label: "Manifest Slot",
                    callback: async (html) => {
                        const chosenLevel = parseInt(html.find("#spell-level-choice").val());
                        await applyChargeEffect(actor, chosenLevel, durationRounds, dailyUses);
                    }
                }
            },
            default: "charge"
        }).render(true);

    } else {
        let availableLevels = [];
        for (let i = 0; i < 3; i++) {
            if (maxLevel - i > 0) availableLevels.push(maxLevel - i);
        }
        const randomLevel = availableLevels[Math.floor(Math.random() * availableLevels.length)] || 1;
        await applyChargeEffect(actor, randomLevel, durationRounds, dailyUses);
    }
}

async function applyChargeEffect(actor, level, rounds, currentUses) {
    await actor.setFlag("pf2e-wellspring-automator", "dailyUses", currentUses + 1);

    const packKey = "world.wellspring-surges"; 
    const pack = game.packs.get(packKey);
    if (!pack) return ui.notifications.error(`Missing compendium '${packKey}'.`);

    const index = await pack.getIndex();
    const entry = index.find(i => i.name === "Wellspring Charge");
    if (!entry) return ui.notifications.warn("Could not find 'Wellspring Charge' in the compendium.");

    const sourceItem = await pack.getDocument(entry._id);
    const effectData = sourceItem.toObject();

    effectData.name = `Wellspring Charge (Level ${level})`;
    effectData.system.duration.value = rounds;
    effectData.system.duration.unit = "rounds";
    
    effectData.flags["pf2e-wellspring-automator"] = {
        isWellspringCharge: true,
        spellLevel: level
    };

    const targetSpEntry = actor.spellcasting.find(e => e.isSpontaneous) || actor.spellcasting.contents[0];
    if (targetSpEntry) {
        const slotKey = `slot${level}`;
        const currentMax = targetSpEntry.system.slots[slotKey].max;
        const currentValue = targetSpEntry.system.slots[slotKey].value;
        
        await targetSpEntry.update({
            [`system.slots.${slotKey}.max`]: currentMax + 1,
            [`system.slots.${slotKey}.value`]: currentValue + 1
        });
        console.log(`PF2e Wellspring Automator | Max slots for Level ${level} temporarily increased.`);
    }

    await actor.createEmbeddedDocuments("Item", [effectData]);

    ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        flavor: `<div style="border-left: 3px solid #d4af37; padding-left: 5px;">
                    <span style='color: #d4af37; font-weight: bold;'>${actor.name} manifests a Level ${level} temporary slot!</span><br>
                    <span style='font-size: 0.9em; font-style: italic; color: #a0a0a0;'>It will collapse into a surge in ${rounds} rounds if unspent.</span>
                 </div>`
    });
}

async function triggerSurgeGenerator(actor) {
    console.log(`PF2e Wellspring Automator | Wellspring Failure! ${actor.name} is surging!`);
    const { generateSurge } = await import('./surge-generator.js');
    await generateSurge(actor); 
}

// --- THE SPATIAL ENGINE: TRINKET SQUALL ---
async function applyTrinketSquallToCanvas(movedTokenId = null, newPos = null) {
    if (!game.user.isGM) return;

    const squallTemplates = canvas.templates.placeables.filter(t => {
        return t.document.getFlag("pf2e", "wellspringDC") || t.document.flags?.pf2e?.origin?.name === "Trinket Squall";
    });

    if (squallTemplates.length === 0) return;

    for (const token of canvas.tokens.placeables) {
        const actor = token.actor;
        if (!actor) continue;

        const checkPos = (movedTokenId === token.id && newPos) ? newPos : token.center;

        let insideAny = false;
        for (const t of squallTemplates) {
            if (t.shape && t.shape.contains(checkPos.x - t.x, checkPos.y - t.y)) {
                insideAny = true;
                break;
            }
        }

        const currentItems = actor.items.filter(i => i.flags["pf2e-wellspring-automator"]?.isTrinketSquallConcealment);

        if (insideAny && currentItems.length === 0) {
            const effectData = {
                name: "Effect: Inside Trinket Squall",
                type: "effect",
                img: "systems/pf2e/icons/spells/mirror-image.webp", 
                system: {
                    level: { value: 1 },
                    duration: { value: 1, unit: "minutes" },
                    description: { value: "You are concealed by illusory rain. Other creatures have concealment to you unless you Disbelieve." }
                },
                flags: { "pf2e-wellspring-automator": { isTrinketSquallConcealment: true } }
            };

            const conditionData = {
                name: "Concealed",
                type: "condition",
                img: "systems/pf2e/icons/conditions/concealed.webp",
                system: { slug: "concealed", active: true },
                flags: { "pf2e-wellspring-automator": { isTrinketSquallConcealment: true } }
            };
            
            await actor.createEmbeddedDocuments("Item", [effectData, conditionData]);
        } 
        else if (!insideAny && currentItems.length > 0) {
            const ids = currentItems.map(i => i.id);
            await actor.deleteEmbeddedDocuments("Item", ids);
        }
    }
}

// Hook: Template Creation Router
Hooks.on("createMeasuredTemplate", async (templateDoc, options, userId) => {
    if (game.user.id !== userId) return;

    // --- LUMINOUS PESTS POST-SWEEP TARGETER ---
    const originUuid = templateDoc.flags?.pf2e?.origin?.uuid || "";
    if (originUuid.includes("Luminous Pests")) {

        setTimeout(async () => {
            const item = await fromUuid(originUuid).catch(() => null);
            if (item && item.actor) {
                const mageToken = canvas.tokens.placeables.find(t => t.actor?.id === item.actor.id);
                if (mageToken) {

                    mageToken.setTarget(true, { user: game.user, releaseOthers: false });
                    console.log(`Wellspring Automator | Mage explicitly added to the swarm!`);
                }
            }
        }, 250); 
    }

    if (originUuid && originUuid.includes("Trinket Squall")) {
        setTimeout(() => applyTrinketSquallToCanvas(), 300);
    }

    if (!originUuid) return;
    const item = await fromUuid(originUuid);
    if (!item || !item.flags["pf2e-wellspring-automator"]?.isSurgeSpell) return;
    

    if (item.name === "Mass Siphon") {
        setTimeout(async () => {
            const templateObj = canvas.templates.get(templateDoc.id) || templateDoc.object;
            if (!templateObj || !templateObj.shape) return;

            const targetedTokens = canvas.tokens.placeables.filter(token => {
                return templateObj.shape.contains(token.center.x - templateDoc.x, token.center.y - templateDoc.y);
            });

            if (targetedTokens.length > 0) {
                const pack = game.packs.get("world.wellspring-surges");
                if (pack) {
                    const index = await pack.getIndex();
                    const effectEntry = index.find(i => i.name === "Mass Siphon Effect");
                    if (effectEntry) {
                        const sourceItem = await pack.getDocument(effectEntry._id);
                        const effectData = sourceItem.toObject();
                        effectData.system.duration = { value: 1, unit: "rounds" };
                        for (const token of targetedTokens) {
                            if (token.actor) await token.actor.createEmbeddedDocuments("Item", [effectData]);
                        }
                    }
                }
            }
            
            new Dialog({
                title: "Remove Template?",
                content: "<p>Remove the zero-gravity template?</p>",
                buttons: {
                    yes: { icon: '<i class="fas fa-trash"></i>', label: "Yes", callback: async () => templateDoc.delete() },
                    no: { icon: '<i class="fas fa-times"></i>', label: "No" }
                },
                default: "yes"
            }).render(true);
        }, 150);
    }


    if (item.name === "Ablative Barrier") {

        setTimeout(async () => {
            const templateObj = canvas.templates.get(templateDoc.id) || templateDoc.object;
            if (!templateObj || !templateObj.shape) return;

            const targetedTokens = canvas.tokens.placeables.filter(token => {
                const isInside = templateObj.shape.contains(token.center.x - templateDoc.x, token.center.y - templateDoc.y);
                const isCaster = token.actor?.id === item.actor?.id;
                const dist = Math.hypot(token.center.x - templateDoc.x, token.center.y - templateDoc.y);
                const withinRange = dist <= (templateDoc.distance * (canvas.dimensions?.distancePixels || 100));
                
                return isInside || (isCaster && withinRange);
            });

            if (targetedTokens.length > 0) {
                const resValue = (item.system.level?.value || 1) * 2;
                

                const effectData = {
                    name: "Effect: Ablative Barrier",
                    type: "effect",
                    img: "icons/magic/defensive/shield-barrier-blue.webp",
                    system: {
                        level: { value: item.system.level?.value || 1 },
                        duration: { value: 1, unit: "minutes" },
                        badge: { type: "value", value: resValue },
                        description: { value: `<p>You have Resistance ${resValue} to all damage. This degrades by 1 for everyone when used.</p>` },
                        rules: [{
                            key: "Resistance",
                            type: "all-damage",
                            value: "@item.badge.value"
                        }]
                    }
                };
                
                for (const token of targetedTokens) {
                    if (token.actor) {
                        const oldBarriers = token.actor.items.filter(i => i.name.includes("Ablative Barrier")).map(i => i.id);
                        if (oldBarriers.length > 0) await token.actor.deleteEmbeddedDocuments("Item", oldBarriers);
                        
                        await token.actor.createEmbeddedDocuments("Item", [effectData]);
                    }
                }
                ui.notifications.info(`Wellspring Automator | Ablative Barrier applied to ${targetedTokens.length} targets!`);
            }

            await templateDoc.delete();

        }, 250);
    }

    if (item.name === "Sudden Downpour") {
        setTimeout(() => {
            new Dialog({
                title: "Remove Template?",
                content: "<p>Remove the sudden downpour template?</p>",
                buttons: {
                    yes: { icon: '<i class="fas fa-trash"></i>', label: "Yes", callback: async () => templateDoc.delete() },
                    no: { icon: '<i class="fas fa-times"></i>', label: "No" }
                },
                default: "yes"
            }).render(true);
        }, 150);
    }


    if (item.name === "Trinket Squall") {
        

        let dc = 15;
        const caster = item.actor;
        if (caster) {
            const entries = caster.spellcasting?.contents || [];
            for (const entry of entries) {
                if (entry.statistic?.dc?.value > dc) {
                    dc = entry.statistic.dc.value;
                }
            }
        }
        
        const globalTrackerData = {
            name: "Trinket Squall (Global Tracker)",
            type: "effect",
            img: "systems/pf2e/icons/spells/illusory-object.webp",
            system: {
                level: { value: item.system.level?.value || 1 },
                duration: { value: 1, unit: "minutes" },
                description: { value: `<p>Disbelieve the illusion.</p><div style="text-align: center;">@Check[type:will|dc:${dc}|traits:illusion,visual,magical,trinket-squall-disbelieve]{Will Save to Disbelieve}</div>` }
            },
            flags: { "pf2e-wellspring-automator": { isGlobalSquallTracker: true } }
        };

        const tokenUpdates = canvas.tokens.placeables
            .filter(t => t.actor)
            .map(t => t.actor.createEmbeddedDocuments("Item", [globalTrackerData]));
        
        await Promise.all(tokenUpdates);

        const anchorData = {
            name: "Effect: Trinket Squall Anchor",
            type: "effect",
            img: "systems/pf2e/icons/spells/telekinetic-projectile.webp",
            system: {
                level: { value: 1 },
                duration: { value: 1, unit: "minutes" },
                description: { value: "Template Anchor" }
            },
            flags: { "pf2e-wellspring-automator": { isSquallAnchor: true, templateId: templateDoc.id } }
        };
        await caster.createEmbeddedDocuments("Item", [anchorData]);

        setTimeout(() => applyTrinketSquallToCanvas(), 500); 
    }
}); 

const debouncedSquallScanner = foundry.utils.debounce(() => applyTrinketSquallToCanvas(), 100);

Hooks.on("updateToken", (tokenDoc, changes) => {
    if (!game.user.isGM) return;
    
    if ("x" in changes || "y" in changes) {
        const newX = changes.x ?? tokenDoc.x;
        const newY = changes.y ?? tokenDoc.y;
        const width = (tokenDoc.width * canvas.grid.size) / 2;
        const height = (tokenDoc.height * canvas.grid.size) / 2;
        const destinationCenter = { x: newX + width, y: newY + height };
        
        applyTrinketSquallToCanvas(tokenDoc.id, destinationCenter);
    }
});

Hooks.on("deleteMeasuredTemplate", async () => {
    if (!game.user.isGM) return;
    setTimeout(() => applyTrinketSquallToCanvas(), 100);
});


Hooks.on("createChatMessage", async (message) => {
    if (game.user.id !== message.author.id) return;

    const flags = message.flags.pf2e?.context;
    if (!flags || flags.type !== "saving-throw") return;
    
    const isConfusion = flags.options?.includes("monstrous-confusion");
    const isVoiceStun = flags.options?.includes("oppressive-voice-stun");
    const isDisbelieve = flags.options?.includes("trinket-squall-disbelieve");
    const isVerdantClutch = flags.options?.includes("verdant-clutch") || message.flavor?.includes("Verdant Clutch");
    
   
    const isGale = flags.options?.some(o => o.includes("sudden-gale")) || message.flavor?.includes("Sudden Gale");
    

    if (!isConfusion && !isVoiceStun && !isDisbelieve && !isVerdantClutch && !isGale) return;

    const actor = message.actor;
    if (!actor) return;
    const outcome = flags.outcome; 
    

    if (isConfusion) {
        if (outcome === "criticalSuccess") {
            const effect = actor.itemTypes.effect.find(i => i.flags["pf2e-wellspring-automator"]?.isMonstrousTransformation);
            if (effect) {

                new Dialog({
                    title: "Conquer the Beast",
                    content: "<p>You critically succeeded! Do you want to end your Monstrous Transformation early, or keep the form?</p>",
                    buttons: {
                        yes: { 
                            icon: '<i class="fas fa-user"></i>', 
                            label: "End Transformation", 
                            callback: async () => {
                                await effect.delete();
                                ui.notifications.info(`Wellspring Automator | ${actor.name} ended the mutation!`);
                            } 
                        },
                        no: { 
                            icon: '<i class="fas fa-paw"></i>', 
                            label: "Keep It",
                            callback: () => console.log(`Wellspring Automator | ${actor.name} chose to keep the beast form.`)
                        }
                    },
                    default: "yes"
                }).render(true);
            }
        } else if (outcome === "failure" || outcome === "criticalFailure") {
            let confusedUuid = "Compendium.pf2e.conditionitems.Item.yblD8fOR1J8rAKEQ";
            const condPack = game.packs.get("pf2e.conditionitems");
            if (condPack) {
                const entry = (await condPack.getIndex()).find(i => i.name === "Confused");
                if (entry) confusedUuid = `Compendium.pf2e.conditionitems.Item.${entry._id}`;
            }

            const wrapperEffect = {
                name: "Effect: Feral Confusion",
                type: "effect",
                img: "systems/pf2e/icons/conditions/confused.webp",
                system: {
                    level: { value: 1 },
                    duration: { value: 1, unit: "rounds", expiry: "turn-start" },
                    description: { value: "<p>The beast brain has taken over! This expires at the start of your next turn.</p>" },
                    rules: [{ key: "GrantItem", uuid: confusedUuid }]
                }
            };
            await actor.createEmbeddedDocuments("Item", [wrapperEffect]);
        }
    }

    else if (isVoiceStun) {
        if (outcome === "failure" || outcome === "criticalFailure") {
            const stunValue = outcome === "criticalFailure" ? 2 : 1;
            const condPack = game.packs.get("pf2e.conditionitems");
            if (condPack) {
                const entry = (await condPack.getIndex()).find(i => i.name === "Stunned");
                if (entry) {
                    const conditionData = (await condPack.getDocument(entry._id)).toObject();
                    conditionData.system.value = { isValued: true, value: stunValue };
                    await actor.createEmbeddedDocuments("Item", [conditionData]);
                }
            }
        }
    }


    else if (isDisbelieve) {
        if (outcome === "success" || outcome === "criticalSuccess") {
            const tracker = actor.itemTypes.effect.find(i => i.flags["pf2e-wellspring-automator"]?.isGlobalSquallTracker);
            if (tracker) await tracker.delete();

            const trueSightData = {
                name: "Effect: Pierced the Squall",
                type: "effect",
                img: "systems/pf2e/icons/spells/true-seeing.webp", 
                system: {
                    level: { value: 1 },
                    duration: { value: 1, unit: "minutes" },
                    description: { value: "<p>You see through the illusory trinkets.</p>" },
                    rules: [{
                        key: "Note",
                        selector: "strike-attack-roll",
                        text: "<span style='font-size: 1.25rem; font-weight: 900; color: #ff6600; text-shadow: 1px 1px 2px black;'>You've pierced the illusion. Ignore concealment caused by Trinket Squall!</span>",
                        title: "Pierced the Squall"
                    }]
                },
                flags: { "pf2e-wellspring-automator": { squallTrueSight: true } }
            };
            await actor.createEmbeddedDocuments("Item", [trueSightData]);
            ui.notifications.info(`Wellspring Automator | ${actor.name} disbelieved the Trinket Squall!`);
        }
    }

    

    else if (isGale) {
        if (outcome === "failure" || outcome === "criticalFailure") {
            const prone = game.pf2e.ConditionManager.getCondition("prone").toObject();
            await actor.createEmbeddedDocuments("Item", [prone]);
            console.log(`Wellspring Automator | Applied Prone to ${actor.name} for Sudden Gale!`);
        }
    }
});


Hooks.on("createItem", (item, options, userId) => {
    if (game.user.id !== userId) return;

    setTimeout(async () => {

        if (item.getFlag("pf2e-wellspring-automator", "applyMentalBroadcast")) {
            const actor = item.parent;
            if (!actor) return;

            const effectData = {
                name: "Effect: Mental Broadcast",
                type: "effect",
                img: "systems/pf2e/icons/spells/mind-reading.webp",
                system: {
                    level: { value: item.system.level?.value || 1 },
                    duration: { value: 1, unit: "minutes", expiry: "turn-start" },
                    description: { value: "Everyone within 30 feet can hear your surface thoughts." }
                },
                flags: { "pf2e-wellspring-automator": { isMentalBroadcastEffect: true } }
            };
            await actor.createEmbeddedDocuments("Item", [effectData]);
        }

       if (item.type === "effect" && item.name === "Effect: Luminous Pests (Critical Failure)") {
            const actor = item.parent;
            if (!actor) return;

            const blindedDoc = game.pf2e.ConditionManager.getCondition("blinded");
            if (blindedDoc) {
                const blindWrapper = {
                    name: "Effect: Luminous Pests Blindness",
                    type: "effect",
                    img: "systems/pf2e/icons/conditions/blinded.webp",
                    system: {
                        level: { value: item.system.level?.value || 1 },
                        duration: { value: 1, unit: "rounds", expiry: "turn-start" },
                        description: { value: "You are blinded for 1 round!" },
                        rules: [{ key: "GrantItem", uuid: blindedDoc.uuid }]
                    }
                };
                
                await actor.createEmbeddedDocuments("Item", [blindWrapper]);
                console.log(`Wellspring Automator | Injected 1-round Blinded Effect onto ${actor.name}!`);
            }
        }

        if (item.type === "effect" && item.name.includes("Verdant Clutch")) {
            const actor = item.parent;
            if (!actor) return;

            let saveDC = null; 

            const lastMsg = game.messages.filter(m => m.content?.includes("Verdant Clutch") || m.flavor?.includes("Verdant Clutch")).pop();
            if (lastMsg) {
                const match = lastMsg.content?.match(/data-pf2-dc="(\d+)"/) || 
                              lastMsg.flavor?.match(/data-pf2-dc="(\d+)"/) || 
                              lastMsg.content?.match(/DC\s*(\d+)/i) || 
                              lastMsg.flavor?.match(/DC\s*(\d+)/i);
                if (match) saveDC = parseInt(match[1]);
            }
            

            if (!saveDC) {
                const originUuid = item.flags?.pf2e?.origin?.uuid;
                if (originUuid) {
                    const spellItem = await fromUuid(originUuid).catch(() => null);
                    if (spellItem && spellItem.actor) {
                        const entries = spellItem.actor.spellcasting?.contents || [];
                        for (const entry of entries) {
                            if (entry.statistic?.dc?.value > (saveDC || 0)) {
                                saveDC = entry.statistic.dc.value;
                            }
                        }
                    }
                }
            }

 
            saveDC = saveDC || 15; 

            await item.update({
                name: `Effect: Verdant Clutch (Escape DC ${saveDC})`,
                "system.description.value": `
                    <p style="text-align: center;">You are trapped by vines!</p>
                    <div style="display: flex; flex-direction: column; gap: 4px; align-items: center;">
                        @Check[type:athletics|dc:${saveDC}|name:Escape (Athletics)|traits:vines]
                        @Check[type:acrobatics|dc:${saveDC}|name:Escape (Acrobatics)|traits:vines]
                    </div>
                    <p style="text-align: center; font-size: 0.85em; margin-top: 6px; color: #888;">
                        <em>(Or use your Unarmed Attack modifier)</em>
                    </p>`
            });
            console.log(`Wellspring Automator | Rewrote Verdant Clutch compendium effect to DC ${saveDC}!`);
        }

    }, 150); 
});


Hooks.on("preCreateItem", (item, data, options, userId) => {
    if (game.user.id !== userId) return;

    if (item.type === "effect" && item.name.includes("Verdant Clutch")) {

        const lastMsg = game.messages.filter(m => m.content.includes("VERDANT CLUTCH") || m.flavor?.includes("Verdant Clutch")).pop();
        let dc = 15; 
        
        if (lastMsg) {
            const match = lastMsg.content.match(/DC\s*(\d+)/) || lastMsg.flavor?.match(/DC\s*(\d+)/);
            if (match) dc = match[1];
        }

        item.updateSource({
            name: `Effect: Verdant Clutch (Escape DC ${dc})`,
            "system.description.value": `
                <p style="text-align: center;">You are trapped by vines!</p>
                <div style="display: flex; flex-direction: column; gap: 4px; align-items: center;">
                    @Check[type:athletics|dc:${dc}|name:Escape (Athletics)|traits:vines]
                    @Check[type:acrobatics|dc:${dc}|name:Escape (Acrobatics)|traits:vines]
                </div>
                <p style="text-align: center; font-size: 0.85em; margin-top: 6px; color: #888;">
                    <em>(Or use your Unarmed Attack modifier)</em>
                </p>`
        });
        
        console.log(`Wellspring Automator | Hijacked Verdant Clutch and baked in DC ${dc}`);
    }
});


Hooks.on("createChatMessage", async (message) => {

    if (game.user.id !== message.author.id) return;


    if (message.flags?.pf2e?.appliedDamage?.isHealing) return;
    if (message.flavor?.toLowerCase().includes("healing")) return;

    const contentStr = message.content?.toLowerCase() || message.flavor?.toLowerCase() || "";


    const isDamageApp = message.flags?.pf2e?.appliedDamage || 
                        (contentStr.includes("damage") && (contentStr.includes("takes") || contentStr.includes("applied") || contentStr.includes("resisted")));
    
    if (!isDamageApp) return;


    let targetActor = null;
    if (message.flags?.pf2e?.appliedDamage?.uuid) {
        targetActor = await fromUuid(message.flags.pf2e.appliedDamage.uuid);
    } else if (message.speaker?.token) {
        targetActor = canvas.tokens.get(message.speaker.token)?.actor;
    } else if (message.speaker?.actor) {
        targetActor = game.actors.get(message.speaker.actor);
    } else if (message.speaker?.alias) {

        targetActor = canvas.tokens.placeables.find(t => t.name === message.speaker.alias)?.actor || 
                      game.actors.find(a => a.name === message.speaker.alias);
    }


    if (targetActor && targetActor.items.some(i => i.name.includes("Ablative Barrier"))) {
        
        let shattered = false;
        let newValue = 0;

        for (const token of canvas.tokens.placeables) {
            const tActor = token.actor;
            if (!tActor) continue;
            
            const barrier = tActor.items.find(i => i.name.includes("Ablative Barrier"));
            if (barrier) {
                const currentBadge = barrier.system.badge?.value || 0;
                if (currentBadge <= 1) {
                    await barrier.delete();
                    shattered = true;
                } else {
                    newValue = currentBadge - 1;
                    await barrier.update({ "system.badge.value": newValue });
                }
            }
        }

        if (shattered) {
            ChatMessage.create({ flavor: `<div style="padding: 5px; text-align: center; color: #ff0000; font-weight: bold; border: 1px solid #ff0000;">The Ablative Barrier has shattered!</div>` });
        } else if (newValue > 0) {
            ChatMessage.create({ flavor: `<div style="padding: 5px; text-align: center; color: #4169e1; font-weight: bold; border: 1px solid #4169e1;">Ablative Barrier degraded! (Now Resistance ${newValue})</div>` });
        }
    }
});

Hooks.on("updateCombat", async (combat, changed) => {

    if (!game.user.isGM) return;

    if (!("turn" in changed) && !("round" in changed)) return;

    const currentCombatant = combat.combatant;
    if (!currentCombatant || !currentCombatant.actor) return;

    const actor = currentCombatant.actor;

const monstrousEffect = actor.itemTypes.effect.find(i => i.flags["pf2e-wellspring-automator"]?.isMonstrousTransformation);
if (monstrousEffect) {
 
    let saveDC = 15;
    const entries = actor.spellcasting?.contents || [];
    for (const entry of entries) {
        if (entry.statistic?.dc?.value > saveDC) {
            saveDC = entry.statistic.dc.value;
        }
    }

  
    const chatFlavor = `
        <div style="padding: 10px; border: 2px solid #8b0000; background: rgba(139, 0, 0, 0.1); border-radius: 4px;">
            <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #8b0000;">FERAL URGES</p>
            <p style="text-align: center; font-size: 0.9em; margin-bottom: 8px;">The beast fights for control! Attempt a Will save.</p>
            <div style="text-align: center;">
                @Check[type:will|dc:${saveDC}|traits:monstrous-confusion]{Will Save to Maintain Control}
            </div>
        </div>`;

    ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        flavor: chatFlavor
    });
    console.log(`Wellspring Automator | Prompted Monstrous Transformation save for ${actor.name}`);
}
    const masterEffect = actor.items.find(i => i.name === "Effect: Emotional Turmoil (Master)");
    if (masterEffect) {
        

        const oldEffects = actor.items.filter(i => i.name.includes("Emotional Turmoil (Euphoria)") || i.name.includes("Emotional Turmoil (Despair)")).map(i => i.id);
        if (oldEffects.length > 0) await actor.deleteEmbeddedDocuments("Item", oldEffects);

     
        const roll = await new Roll("1d20").evaluate({ async: true });
        const isSuccess = roll.total >= 11;
    
        const flavorColor = isSuccess ? "#008000" : "#8b0000";
        const flavorText = isSuccess ? "Success! (+2 Status Bonus)" : "Failure! (-2 Status Penalty)";
        const chatFlavor = `<div style="border-left: 3px solid ${flavorColor}; padding-left: 5px;">
            <span style='color: ${flavorColor}; font-weight: bold;'>Emotional Turmoil (DC 11)</span><br>
            <span style='font-size: 0.9em;'>${flavorText}</span>
        </div>`;
        
        await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: chatFlavor });

       
        const modifier = isSuccess ? 2 : -2;
        const effectName = isSuccess ? "Effect: Emotional Turmoil (Euphoria)" : "Effect: Emotional Turmoil (Despair)";
        const img = isSuccess ? "systems/pf2e/icons/spells/heroism.webp" : "systems/pf2e/icons/spells/abyssal-wrath.webp";

        const childEffect = {
            name: effectName,
            type: "effect",
            img: img,
            system: {
                level: { value: 1 },
                duration: { value: 1, unit: "rounds", expiry: "turn-start" },
                description: { value: `You have a ${modifier} status modifier to attacks, saves, and skills.` },
                rules: [
                    { key: "FlatModifier", selector: "attack", type: "status", value: modifier },
                    { key: "FlatModifier", selector: "saving-throw", type: "status", value: modifier },
                    { key: "FlatModifier", selector: "skill-check", type: "status", value: modifier }
                ]
            }
        };

        await actor.createEmbeddedDocuments("Item", [childEffect]);
        console.log(`Wellspring Automator | Rolled Emotional Turmoil for ${actor.name} and applied ${effectName}`);
    }
});