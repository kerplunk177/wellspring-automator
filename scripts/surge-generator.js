// Master reference table moved to the top so the UI dialog can read the names
const SURGE_DATA = {
    1: { name: "Energy Unleashed", desc: "Raw evocation energy detonates." },
    2: { name: "Positive Energy Expulsion", desc: "Life force violently bursts outward." },
    3: { name: "Mass Siphon", desc: "Gravity warps and fails around you." },
    4: { name: "Magical Nemesis", desc: "A hostile entity is ripped into reality." },
    5: { name: "Monstrous Transformation", desc: "Your form grotesquely twists." },
    6: { name: "Sudden Gale", desc: "Disturbed weather lashes the area." },
    7: { name: "Tremor", desc: "The earth trembles and cracks." },
    8: { name: "Oppressive Voice", desc: "A divine or ancestral voice overwhelms you." },
    9: { name: "Trinket Squall", desc: "Illusory junk rains from the heavens." },
    10: { name: "Antimagic Eruption", desc: "Magic itself begins to unravel." },
    11: { name: "Mental Broadcast", desc: "Your surface thoughts are projected to all." },
    12: { name: "Verdant Clutch", desc: "Plants and vines explode from the ground." },
    13: { name: "Tinge of Terror", desc: "Pure dread washes over everyone." },
    14: { name: "Strike up the Band", desc: "Orchestral music follows your every move." },
    15: { name: "Life Sap", desc: "Your vitality is drained into the ether." },
    16: { name: "Ablative Barrier", desc: "Energy forms a protective, flickering shell." },
    17: { name: "Luminous Pests", desc: "Colorful glowing creatures swarm the area." },
    18: { name: "Emotional Turmoil", desc: "A swirl of conflicting emotions overwhelms you." },
    19: { name: "Sudden Downpour", desc: "Water cascades from the sky." },
    20: { name: "Spell Surge", desc: "Your magic peaks in a moment of clarity." }
};

export function registerSurgeHooks() {
    console.log("PF2e Wellspring Automator | Surge hooks registered.");
}

export async function generateSurge(actor, forcedSpellLevel = null, forcedRollResult = null) {
    console.log(`PF2e Wellspring Automator | Initiating surge for ${actor.name}`);

    // 1. Nuclear Spell Level & DC Scraping
    let maxLevel = 0;
    let spellDC = 10;

    console.log(`PF2e Wellspring Automator | Scanning items on ${actor.name}...`);

    actor.items.forEach(item => {
        if (item.type === "spellcastingEntry") {
            const level = item.system.maxSpellLevel || item.system.highestLevel || 0;
            const dc = item.statistic?.dc?.value || item.system.spelldc?.dc || 10;
            
            console.log(`PF2e Wellspring Automator | Found: ${item.name} | Level: ${level} | DC: ${dc}`);
            
            if (level > maxLevel) {
                maxLevel = level;
                spellDC = dc;
            }
        }
    });

    if (maxLevel === 0) {
        maxLevel = actor.system.details.level.value ? Math.ceil(actor.system.details.level.value / 2) : 1;
        spellDC = actor.system.attributes.spellDC?.value || actor.system.proficiencies.spellcasting?.dc || 10;
        console.log(`PF2e Wellspring Automator | No item entry found. Using character level fallback: Level ${maxLevel}, DC ${spellDC}`);
    }

    let availableLevels = [];
    for (let i = 0; i < 3; i++) {
        if (maxLevel - i > 0) availableLevels.push(maxLevel - i);
    }

    const surgeLevel = forcedSpellLevel || availableLevels[Math.floor(Math.random() * availableLevels.length)] || 1;

    // Check for the Wellspring Control Feat
    const hasControlFeat = actor.items.some(i => i.name.includes("Wellspring Control") || i.slug === "wellspring-control");

    // If a GM or macro forced a specific roll, skip the dice entirely
    if (forcedRollResult) {
        await pushSurgeChatCard(actor, forcedRollResult, surgeLevel, spellDC);
        return;
    }

    // 2. THE FORTUNE ROUTE (Wellspring Control)
    if (hasControlFeat) {
        console.log(`PF2e Wellspring Automator | Wellspring Control feat detected for ${actor.name}. Rolling twice.`);

        const roll1 = await new Roll("1d20").evaluate({ async: true });
        const roll2 = await new Roll("1d20").evaluate({ async: true });
        const res1 = roll1.total;
        const res2 = roll2.total;

        const suspenseMessage = await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: actor }),
            flavor: `<span style='color: #8a2be2; font-style: italic; font-weight: bold; font-size: 1.2em;'>Volatile magic warps around ${actor.name}... but they exert control!</span>`,
            type: CONST.CHAT_MESSAGE_TYPES.ROLL,
            rolls: [roll1, roll2] 
        });

        if (game.dice3d) {
            try {
                await new Promise(r => setTimeout(r, 200));
                await game.dice3d.waitFor3DAnimationByMessageID(suspenseMessage.id);
            } catch (error) {
                console.error("PF2e Wellspring Automator | DSN wait failed.");
            }
        } else {
            await new Promise(r => setTimeout(r, 2000));
        }

        if (suspenseMessage) await suspenseMessage.delete();

        // If they rolled doubles, save them a click and just execute it
        if (res1 === res2) {
            await pushSurgeChatCard(actor, res1, surgeLevel, spellDC);
            return;
        }

        let choiceMade = false;

        new Dialog({
            title: "Wellspring Control",
            content: `
                <div style="text-align: center; margin-bottom: 12px; font-size: 1.1em;">
                    <p>You seize control of the surging magic!</p>
                </div>
                <div style="display: flex; gap: 10px; margin-bottom: 15px;">
                    <div style="flex: 1; border: 1px solid #8a2be2; border-radius: 4px; padding: 8px; background: rgba(20, 10, 30, 0.4);">
                        <strong style="color: #d4af37;">[${res1}] ${SURGE_DATA[res1]?.name || 'Unknown'}</strong><br>
                        <span style="font-size: 0.9em; font-style: italic; color: #ccc;">${SURGE_DATA[res1]?.desc || 'Unknown effect'}</span>
                    </div>
                    <div style="flex: 1; border: 1px solid #8a2be2; border-radius: 4px; padding: 8px; background: rgba(20, 10, 30, 0.4);">
                        <strong style="color: #d4af37;">[${res2}] ${SURGE_DATA[res2]?.name || 'Unknown'}</strong><br>
                        <span style="font-size: 0.9em; font-style: italic; color: #ccc;">${SURGE_DATA[res2]?.desc || 'Unknown effect'}</span>
                    </div>
                </div>
            `,
            buttons: {
                choice1: {
                    icon: '<i class="fas fa-dice-one"></i>',
                    label: `Select [${res1}]`,
                    callback: async () => {
                        choiceMade = true;
                        await pushSurgeChatCard(actor, res1, surgeLevel, spellDC);
                    }
                },
                choice2: {
                    icon: '<i class="fas fa-dice-two"></i>',
                    label: `Select [${res2}]`,
                    callback: async () => {
                        choiceMade = true;
                        await pushSurgeChatCard(actor, res2, surgeLevel, spellDC);
                    }
                }
            },
            default: "choice1",
            close: async () => {
                if (!choiceMade) {
                    ui.notifications.warn(`Wellspring Control window closed. The magic forces its way out!`);
                    await pushSurgeChatCard(actor, res1, surgeLevel, spellDC);
                }
            }
        }).render(true);

    } 
    // 3. THE STANDARD ROUTE
    else {
        const surgeRoll = await new Roll("1d20").evaluate({ async: true });
        const finalResult = surgeRoll.total;
        
        const suspenseMessage = await surgeRoll.toMessage({
            speaker: ChatMessage.getSpeaker({ actor: actor }),
            flavor: `<span style='color: #8a2be2; font-style: italic; font-weight: bold; font-size: 1.2em;'>Volatile magic warps around ${actor.name}...</span>`,
        });

        if (game.dice3d) {
            try {
                await new Promise(r => setTimeout(r, 200)); 
                await game.dice3d.waitFor3DAnimationByMessageID(suspenseMessage.id);
            } catch (error) {
                console.error("PF2e Wellspring Automator | DSN wait failed.");
            }
        } else {
            await new Promise(r => setTimeout(r, 2000));
        }

        if (suspenseMessage) await suspenseMessage.delete();
        
        await pushSurgeChatCard(actor, finalResult, surgeLevel, spellDC);
    }
}

async function pushSurgeChatCard(actor, result, spellLevel, spellDC) {
    const currentSurge = SURGE_DATA[result] || { name: `Surge #${result}`, desc: "Uncontrolled magic triggers!" };
    const flavorText = `<strong>${currentSurge.name}!</strong> ${currentSurge.desc}`;

    const html = `
        <div class="wellspring-surge-card" style="border: 2px solid #8a2be2; border-radius: 5px; background: rgba(20, 10, 30, 0.85); color: #e0e0e0; padding: 8px; box-shadow: 0 0 12px rgba(138, 43, 226, 0.6);">
            <header class="surge-header" style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #8a2be2; margin-bottom: 6px; padding-bottom: 4px; color: #d4af37; font-weight: bold;">
                <h3 style="margin: 0;">Wellspring Surge</h3>
                <span class="surge-level">Level ${spellLevel}</span>
            </header>
            
            <div class="surge-content">
                <p class="surge-flavor" style="font-style: italic; margin-bottom: 10px; color: #bfa3d9;">${flavorText}</p>
                <div class="surge-mechanics" style="margin-top: 8px; display: flex; flex-direction: column; gap: 5px;">
                    <button type="button" class="surge-execute-btn" data-action="execute-surge" data-surge-id="${result}" data-level="${spellLevel}" data-dc="${spellDC}">Execute ${currentSurge.name}</button>
                </div>
            </div>
            
            <footer class="surge-footer" style="margin-top: 8px; padding-top: 4px; border-top: 1px solid rgba(138, 43, 226, 0.5); font-size: 0.8em; color: #a0a0a0;">
                <div style="margin-bottom: 4px; font-style: italic;">*Surge level is randomly selected from your top three spell tiers.</div>
                <div style="text-align: right; font-size: 1.1em; color: #d4af37; font-weight: bold;">Spell DC: ${spellDC}</div>
            </footer>
        </div>
    `;

    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: actor }),
        content: html,
        type: CONST.CHAT_MESSAGE_TYPES.OTHER
    });
}