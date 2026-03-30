// Helper to prompt the GM/Player for damage type
async function chooseDamageType() {
    return new Promise((resolve) => {
        const types = ["fire", "cold", "electricity", "acid", "sonic", "force", "bludgeoning", "piercing", "slashing"];
        let optionsHtml = "";
        types.forEach(t => {
            optionsHtml += `<option value="${t}" ${t === 'fire' ? 'selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`;
        });

        new Dialog({
            title: "Energy Unleashed: Elemental Flavor",
            content: `
                <div style="margin-bottom: 10px;">The environment warps the surge! Choose the damage type:</div>
                <form>
                    <div class="form-group" style="margin-bottom: 15px;">
                        <label><strong>Damage Type:</strong></label>
                        <select id="surge-damage-type" style="width: 100%;">${optionsHtml}</select>
                    </div>
                </form>
            `,
            buttons: {
                select: {
                    icon: "<i class='fas fa-fire'></i>",
                    label: "Unleash",
                    callback: (html) => {
                        resolve(html.find("#surge-damage-type").val());
                    }
                }
            },
            default: "select",
            close: () => resolve("fire") // Fallback to fire if they just close the window
        }).render(true);
    });
}

// Helper to calculate standard PF2e summon levels
function getSummonLevel(spellLevel) {
    const scaling = { 1: -1, 2: 1, 3: 2, 4: 3, 5: 5, 6: 7, 7: 9, 8: 11, 9: 13, 10: 15 };
    return scaling[spellLevel] || -1;
}

export async function executeSurgePayload(actor, surgeId, spellLevel, spellDC) {
    console.log(`PF2e Wellspring Automator | Fetching Surge #${surgeId} for ${actor.name}`);

    const packKey = "world.wellspring-surges"; 
    const pack = game.packs.get(packKey);

    if (!pack) return ui.notifications.error(`Wellspring Automator: Could not find the compendium '${packKey}'.`);

    const surgeName = `Surge ${surgeId}`;
    const index = await pack.getIndex();
    const entry = index.find(i => i.name === surgeName);

    if (!entry) return ui.notifications.warn(`Wellspring Automator: Could not find "${surgeName}" in the compendium.`);

    const sourceItem = await pack.getDocument(entry._id);
    const itemData = sourceItem.toObject();

    // 1. Dynamic Scaling and Renaming
    itemData.system.level.value = spellLevel;
    
    const surgeNames = {
        1: "Energy Unleashed", 2: "Positive Energy Expulsion", 3: "Mass Siphon",
        4: "Magical Nemesis", 5: "Monstrous Transformation", 6: "Sudden Gale",
        7: "Tremor", 8: "Oppressive Voice", 9: "Trinket Squall",
        10: "Antimagic Eruption", 11: "Mental Broadcast", 12: "Verdant Clutch",
        13: "Tinge of Terror", 14: "Strike up the Band", 15: "Life Sap",
        16: "Ablative Barrier", 17: "Luminous Pests", 18: "Emotional Turmoil",
        19: "Sudden Downpour", 20: "Spell Surge"
    };
    
    itemData.name = surgeNames[surgeId] || `Surge ${surgeId}`;

    // 2. Spellcasting Entry Assignment
    const spellcastingEntry = actor.items.find(i => i.type === "spellcastingEntry" && i.system.prepared?.value === "spontaneous") 
                           || actor.items.find(i => i.type === "spellcastingEntry");

    if (spellcastingEntry) {
        itemData.system.location = { value: spellcastingEntry.id };
    } else {
        console.warn("PF2e Wellspring Automator | No spellcasting entry found.");
    }

    // 3. The Mechanical Overrides
    switch (surgeId) {
        case 1: {
            const dmgType = await chooseDamageType();
            itemData.system.area = { type: "burst", value: 10 };
            itemData.system.defense = { save: { statistic: "reflex", basic: true } };
            itemData.system.damage = {
                "0": {
                    formula: `${spellLevel * 2}d6`,
                    type: dmgType, 
                    category: null
                }
            };
            // Append the chosen flavor to the description
            itemData.system.description.value += `<hr><p><em>The chaotic energy coalesces into violent <strong>${dmgType}</strong> damage!</em></p>`;
            break;
        }
        case 2: {
            itemData.system.area = { type: "burst", value: 20 };
            itemData.system.defense = { save: { statistic: "will", basic: true } };
            
            const currentTraits = itemData.system.traits?.value || [];
            itemData.system.traits = { 
                value: [...new Set([...currentTraits, "vitality", "positive", "healing"])] 
            };

            itemData.system.damage = {
                "0": { formula: `${spellLevel}d8`, type: "vitality", category: null }
            };
            break;
        }
        case 3: {
            itemData.system.area = { type: "emanation", value: 30 };
            itemData.system.traits = { value: ["transmutation", "magical"] };
            
            if (itemData.system.defense) delete itemData.system.defense;
            itemData.system.damage = {};
            
            // Tell your AOE module to completely ignore this spell
            itemData.flags["aoe-easy-resolve"] = { ignoreAoE: true };
            
            itemData.system.description.value += `<hr>
                <div style="padding: 8px; border: 1px solid #8a2be2; background: rgba(138, 43, 226, 0.1);">
                    <p style="text-align: center; margin-bottom: 0;"><strong>Zero-Gravity Field:</strong> Drawing the template automatically applies the Mass Siphon buff to all caught targets for 1 round.</p>
                </div>`;
            break;
        }
        case 4: {
            itemData.system.traits = { value: ["conjuration", "teleportation", "magical"] };
            
            if (itemData.system.area) delete itemData.system.area;
            if (itemData.system.defense) delete itemData.system.defense;
            itemData.system.damage = {};
            
            // Calculate and inject the target summon level
            const monsterLevel = getSummonLevel(spellLevel);
            itemData.system.description.value += `<hr>
                <div style="padding: 8px; border: 1px solid #d4af37; background: rgba(212, 175, 55, 0.1);">
                    <h3 style="margin: 0; color: #d4af37; text-align: center;">Target Summon Level: <strong>${monsterLevel}</strong></h3>
                    <p style="text-align: center; margin-bottom: 0;">Spawn a hostile creature of this level within 60 feet and roll initiative!</p>
                </div>`;
            break;
            
        }
        case 5: {
            const transformData = await new Promise((resolve) => {
                new Dialog({
                    title: "Monstrous Transformation",
                    content: `
                        <div style="margin-bottom: 10px;">The mana warps your flesh! Describe your new weapons.</div>
                        <form>
                            <div class="form-group"><label>Weapon Name:</label><input type="text" id="trans-name" value="Mutated Claws"></div>
                            <div class="form-group">
                                <label>Damage Type:</label>
                                <select id="trans-type">
                                    <option value="slashing">Slashing</option>
                                    <option value="piercing">Piercing</option>
                                    <option value="bludgeoning">Bludgeoning</option>
                                </select>
                            </div>
                        </form>`,
                    buttons: {
                        morph: {
                            icon: '<i class="fas fa-dna"></i>',
                            label: "Morph",
                            callback: (html) => resolve({
                                name: html.find("#trans-name").val(),
                                type: html.find("#trans-type").val()
                            })
                        }
                    },
                    default: "morph"
                }).render(true);
            });

            itemData.system.traits = { value: ["polymorph", "transmutation", "magical"] };
            if (itemData.system.area) delete itemData.system.area;
            if (itemData.system.defense) delete itemData.system.defense;
            itemData.system.damage = {};

            const strikeRule = {
                key: "Strike",
                label: transformData.name,
                category: "unarmed",
                img: "systems/pf2e/icons/unarmed-attacks/claws.webp",
                damage: { base: { damageType: transformData.type, dice: 1, die: "d6" } },
                traits: ["agile", "finesse", "magical", "unarmed"]
            };

            const effectEntry = index.find(i => i.name === "Monstrous Effect");
            if (effectEntry) {
                const effectDoc = await pack.getDocument(effectEntry._id);
                const effectData = effectDoc.toObject();
                effectData.name = `Transformation: ${transformData.name}`;
                
                effectData.system.duration = { value: 1, unit: "minutes", expiry: "turn-start" };
                effectData.system.rules = [strikeRule];
                
                effectData.flags = effectData.flags || {};
                effectData.flags["pf2e-wellspring-automator"] = {
                    isMonstrousTransformation: true,
                    confusionDC: spellDC
                };
                
                effectData.system.description.value = `
                    <p>At the start of each of your turns, you must attempt a Will save or be <strong>Confused</strong> until the start of your next turn.</p>
                    <p>@Check[type:will|dc:${spellDC}|traits:magical,mental,monstrous-confusion]{Will Save vs Confusion}</p>
                    <hr>
                    <p><em>Critical Success:</em> The transformation automatically ends.</p>`;
                
                await actor.createEmbeddedDocuments("Item", [effectData]);

                await ChatMessage.create({
                    speaker: ChatMessage.getSpeaker({ actor: actor }),
                    content: `
                        <div style="border: 2px solid #8b0000; border-radius: 4px; padding: 8px; background: rgba(139, 0, 0, 0.1);">
                            <h3 style="color: #8b0000; margin-bottom: 5px; font-weight: bold; border-bottom: 1px solid #8b0000;">Unnatural Transformation</h3>
                            <p style="margin-bottom: 8px;">The mutating magic fights for control! You must attempt a Will save to retain your senses or become <strong>Confused</strong>.</p>
                            <div style="text-align: center; margin-bottom: 8px;">
                                @Check[type:will|dc:${spellDC}|traits:magical,mental,monstrous-confusion]{Will Save vs Confusion}
                            </div>
                            <p style="text-align: center; font-size: 0.9em; font-style: italic; color: #a0a0a0;">Results are processed automatically.</p>
                        </div>
                    `
                });
            }

            itemData.system.description.value = `
                <div style="padding: 8px; border: 1px solid #8b0000; background: rgba(139, 0, 0, 0.1);">
                    <p><strong>${actor.name}</strong> undergoes an unnatural transformation, manifesting <strong>${transformData.name}</strong>!</p>
                </div>`;
            break;
        }
        case 6: {
            itemData.system.area = { type: "line", value: 60 };
            itemData.system.traits = { value: ["air", "evocation", "magical"] };
            itemData.system.defense = { save: { statistic: "fortitude", basic: false } };
            itemData.system.damage = {}; 
            
            let proneUuid = "Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60";
            const condPack = game.packs.get("pf2e.conditionitems");
            if (condPack) {
                const condIndex = await condPack.getIndex();
                const proneEntry = condIndex.find(i => i.name === "Prone");
                if (proneEntry) proneUuid = `Compendium.pf2e.conditionitems.Item.${proneEntry._id}`;
            }

            itemData.flags["aoe-easy-resolve"] = {
                effects: {
                    failure: proneUuid,
                    criticalFailure: proneUuid
                }
            };
            
            // Cleaned up the text exactly how you asked
            itemData.system.description.value += `<hr>
                <div style="padding: 8px; border: 1px solid #708090; background: rgba(112, 128, 144, 0.1);">
                    <p style="text-align: center; margin-bottom: 0;"><strong>Sudden Gale:</strong> Creatures in the line must succeed at a Fortitude save. On a <strong>Failure</strong> or <strong>Critical Failure</strong>, they are knocked Prone. On a <strong>Critical Failure</strong>, they are also pushed 10 feet.</p>
                </div>`;
            break;
        }
        case 7: {
            itemData.system.area = { type: "emanation", value: 30 };
            itemData.system.traits = { value: ["earth", "evocation", "magical"] };
            itemData.system.defense = { save: { statistic: "reflex", basic: true } };
            
            const charLevel = actor.system.details.level.value || 1;
            itemData.system.damage = {
                "0": { formula: `${charLevel}`, type: "bludgeoning", category: null }
            };
            
      
            let proneUuid = "Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60";
            const condPack = game.packs.get("pf2e.conditionitems");
            if (condPack) {
                const condIndex = await condPack.getIndex();
                const proneEntry = condIndex.find(i => i.name === "Prone");
                if (proneEntry) proneUuid = `Compendium.pf2e.conditionitems.Item.${proneEntry._id}`;
            }

        
            itemData.flags["aoe-easy-resolve"] = {
                effects: {
                    failure: proneUuid,
                    criticalFailure: proneUuid
                }
            };
            
            itemData.system.description.value += `<hr>
                <div style="padding: 8px; border: 1px solid #8b4513; background: rgba(139, 69, 19, 0.1);">
                    <p style="margin-bottom: 8px;"><strong>Tremor:</strong> A violent earthquake deals flat damage equal to your level.</p>
                    <p style="margin-bottom: 0; font-size: 0.9em;"><strong>Failure/Crit Failure:</strong> Target is knocked <strong>Prone</strong>. The area of the emanation template is now difficult terrain.</p>
                </div>`;
            break;
        }
        case 8: {
            itemData.system.traits = { value: ["divination", "mental", "nonlethal", "magical"] };
            
            if (itemData.system.area) delete itemData.system.area;
            
            itemData.system.defense = { save: { statistic: "will", basic: true } };
            itemData.system.damage = {
                "0": { formula: `${spellLevel}d4`, type: "mental", category: null }
            };

            itemData.system.description.value += `<hr>
                <div style="padding: 8px; border: 1px solid #483d8b; background: rgba(72, 61, 139, 0.1);">
                    <p style="text-align: center; margin-bottom: 8px;"><strong>Oppressive Voice:</strong> The voice of a higher power forcefully overrides your consciousness!</p>
                    <div style="text-align: center; margin-bottom: 8px;">
                        @Check[type:will|dc:${spellDC}|traits:magical,mental,oppressive-voice-stun]{Will Save vs Oppressive Voice}
                    </div>
                    <p style="text-align: center; font-size: 0.9em; font-style: italic; color: #a0a0a0;">Stun penalties are processed automatically.</p>
                </div>`;
            break;
        }
        case 9: {
            itemData.system.area = { type: "burst", value: 40 };
            itemData.system.traits = { value: ["illusion", "visual", "magical"] };
            
            if (itemData.system.defense) delete itemData.system.defense;
            itemData.system.damage = {}; 
            itemData.flags["aoe-easy-resolve"] = { ignoreAoE: true };
            
            // Flag for the global application hook
            itemData.flags.pf2e = itemData.flags.pf2e || {};
            itemData.flags.pf2e.wellspringDC = spellDC;
            itemData.flags["pf2e-wellspring-automator"] = { isGlobalSquall: true };
            
            itemData.system.description.value += `<hr>
                <div style="padding: 8px; border: 1px solid #00ced1; background: rgba(0, 206, 209, 0.1);">
                    <p style="text-align: center; margin-bottom: 8px;"><strong>Trinket Squall:</strong> Illusory objects rain down!</p>
                    <p style="text-align: center; font-size: 0.9em;"><strong>Automation:</strong> Draw the 40-foot burst. Every token on the scene has received a tracker to disbelieve the illusion.</p>
                </div>`;
            break;
        }
        case 10: {
            itemData.system.area = { type: "burst", value: 10 };
            itemData.system.traits = { value: ["abjuration", "magical"] };
            
            itemData.system.damage = {};
            if (itemData.system.defense) delete itemData.system.defense;

            // Fix: Re-add the flag to prevent the AoE Easy Resolve prompt
            itemData.flags["aoe-easy-resolve"] = { ignoreAoE: true };

            const counteractMod = spellDC - 10;

            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #ff4500; background: rgba(255, 69, 0, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #ff4500;">ANTIMAGIC ERUPTION</p>
                    <p style="margin-bottom: 8px; font-size: 0.9em;">The surge attempts to <strong>Counteract</strong> a random spell active on <strong>you</strong> and <strong>each creature</strong> in the burst.</p>
                    
                    <div style="text-align: center; margin-top: 10px;">
                        <span style="display: block; padding: 5px; border: 1px solid #ff4500; background: rgba(0,0,0,0.3); border-radius: 3px;">
                            [[/r 1d20 + ${counteractMod} #Counteract Check (Rank ${spellLevel})]]
                        </span>
                    </div>
                    
                    <p style="text-align: center; font-size: 0.8em; color: #bbb; margin-top: 5px;">
                        (Counteract Rank: ${spellLevel} | Target: Random active spell)
                    </p>
                </div>`;
            break;
        }
        case 11: {
            itemData.system.traits = { value: ["detection", "divination", "mental", "magical"] };
            itemData.system.damage = {};
            if (itemData.system.defense) delete itemData.system.defense;

            // Grant the compendium effect directly
            itemData.system.rules = [{
                key: "GrantItem",
                uuid: "Compendium.world.wellspring-surges.Item.VTZDnsk8NWDMRwf1", 
                flag: "mentalBroadcast"
            }];

            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #4169e1; background: rgba(65, 105, 225, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #4169e1;">MENTAL BROADCAST</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        For <strong>1 minute</strong>, everyone within 30 feet hears your surface thoughts.
                    </p>
                </div>`;
            break;
        }
        case 12: {
            itemData.system.area = { type: "emanation", value: 20 };
            itemData.system.traits = { value: ["conjuration", "plant", "magical"] };
            itemData.system.defense = { save: { statistic: "reflex", basic: false } };
            itemData.system.damage = {};

            // Feed AoE Easy Resolve the raw compendium string
            const verdantUuid = "Compendium.world.wellspring-surges.Item.jHyeAqkNG6lF6OcG";
            itemData.flags["aoe-easy-resolve"] = {
                effects: {
                    failure: verdantUuid,
                    criticalFailure: verdantUuid
                }
            };

            // Print the DC loud and proud so the interceptor can scrape it
            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #228b22; background: rgba(34, 139, 34, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #228b22;">VERDANT CLUTCH</p>
                    <p style="text-align: center; font-size: 1.1em; font-weight: bold;">Escape DC: ${spellDC}</p>
                </div>`;
            break;
        }
        case 13: {
            itemData.system.area = { type: "emanation", value: 20 };
            itemData.system.traits = { value: ["emotion", "enchantment", "fear", "mental", "magical"] };
            itemData.system.defense = { save: { statistic: "will", basic: false } };
            itemData.system.damage = {};

            itemData.system.slug = "tinge-of-terror";

            // The vanilla PF2e Frightened condition (defaults to 1)
            const fright1Uuid = "Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL";
  
            const fright2Uuid = "Compendium.world.wellspring-surges.Item.hFL0DNwlnVEtBxSi";


            itemData.flags["aoe-easy-resolve"] = {
                effects: {
                    failure: fright1Uuid,
                    criticalFailure: fright2Uuid
                }
            };

            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #8b008b; background: rgba(139, 0, 139, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #8b008b;">TINGE OF TERROR</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        A wave of powerful fright washes over the area.<br>
                        <strong>Failure:</strong> @UUID[${fright1Uuid}]{Frightened 1}<br>
                        <strong>Critical Failure:</strong> @UUID[${fright1Uuid}]{Frightened 2}
                    </p>
                </div>`;
            break;
        }
        case 14: {
            itemData.system.area = null;
            itemData.system.defense = null;
            itemData.system.damage = {};
            itemData.system.traits = { value: ["auditory", "illusion", "magical"] };

            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #daa520; background: rgba(218, 165, 32, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #daa520;">STRIKE UP THE BAND</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        Dynamic orchestral theme music begins blasting from your location!<br>
                        <strong>You and all allies within 30 feet receive the modifiers.</strong>
                    </p>
                </div>`;
            break;
        }
        case 15: {
            itemData.system.area = null;
            itemData.system.defense = null;
            itemData.system.damage = {};
            itemData.system.traits = { value: ["necromancy", "magical"] };

            // Core PF2e UUIDs just for the visual chat card links
            const drainedUuid = "Compendium.pf2e.conditionitems.Item.4D2KBtexWXa6oUMR";
            const doomedUuid = "Compendium.pf2e.conditionitems.Item.3uh1r86TzbQvosxv";
            const enfeebledUuid = "Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7";

            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #8b0000; background: rgba(139, 0, 0, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #8b0000;">LIFE SAP</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        The surge violently drains your life force and physical strength!<br>
                        <strong>You become @UUID[${drainedUuid}]{Drained 1}, @UUID[${doomedUuid}]{Doomed 1}, and @UUID[${enfeebledUuid}]{Enfeebled 2} (1 minute).</strong>
                    </p>
                </div>`;
            break;
        }
        case 16: {
            itemData.system.area = { type: "burst", value: 20 }; 
            
            itemData.system.defense = null;
            itemData.system.damage = {};
            
            itemData.system.traits = itemData.system.traits || { value: [] };
            itemData.system.traits.value.push("abjuration", "force", "magical");

            itemData.flags["aoe-easy-resolve"] = { ignoreAoE: true };

            itemData.system.description = itemData.system.description || { value: "" };
            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #4169e1; background: rgba(65, 105, 225, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #4169e1;">ABLATIVE BARRIER</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        A hive-mind shield surrounds you and your allies!<br>
                        Place the template to instantly apply the resistance buff.
                    </p>
                </div>`;
            break;
        }
        case 17: {
            itemData.system.area = { type: "cone", value: 30 };
            itemData.system.defense = { save: { statistic: "will", basic: false } };
            
            itemData.system.traits = itemData.system.traits || { value: [] };
            itemData.system.traits.value = itemData.system.traits.value || [];
            itemData.system.traits.value.push("illusion", "visual", "magical");
            

            const failUuid = "Compendium.world.wellspring-surges.Item.Bfdnr2KEoZBI9vyF";
            const critFailUuid = "Compendium.world.wellspring-surges.Item.qz6wouu7qATzYu15";

            itemData.flags["aoe-easy-resolve"] = {
                effects: {
                    failure: failUuid,
                    criticalFailure: critFailUuid
                }
            };

            itemData.system.description = itemData.system.description || { value: "" };
            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #ffd700; background: rgba(255, 215, 0, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #ffd700;">LUMINOUS PESTS</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        A blinding swarm of light erupts from you!<br>
                        <strong>Failure:</strong> Dazzled (1 minute).<br>
                        <strong>Critical Failure:</strong> Blinded (1 round) and Dazzled (1 minute).<br><br>
                        <span style="font-size: 0.85em; font-style: italic; color: #888;">(Note: You are caught in your own swarm! Roll a save for yourself.)</span>
                    </p>
                </div>`;
            break;
        }

        case 18: {
            itemData.system.area = null;
            itemData.system.defense = null;
            itemData.system.damage = {};
            itemData.system.traits = { value: ["emotion", "enchantment", "mental", "magical"] };

            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #ff1493; background: rgba(255, 20, 147, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #ff1493;">EMOTIONAL TURMOIL</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        A swirl of conflicting emotions overwhelms you!<br>
                        <strong>For 1 minute:</strong> At the start of your turn, roll a DC 11 Flat Check.<br>
                        <strong>Success:</strong> +2 status bonus to attacks, saves, and skills.<br>
                        <strong>Failure:</strong> -2 status penalty to attacks, saves, and skills.
                    </p>
                </div>`;
            break;
        }
        case 19: {
            itemData.system.area = { type: "burst", value: 10 };
            itemData.system.defense = null;
            itemData.system.damage = {};
            
            // Core traits
            itemData.system.traits = itemData.system.traits || { value: [] };
            itemData.system.traits.value = ["evocation", "water", "magical"];


            itemData.flags["aoe-easy-resolve"] = { ignoreAoE: true };

            itemData.system.description = itemData.system.description || { value: "" };
            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #00bfff; background: rgba(0, 191, 255, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #00bfff;">SUDDEN DOWNPOUR</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        A torrent of water cascades from above in a 10-foot burst!<br><br>
                        <strong>Non-magical fires:</strong> Extinguished automatically.<br>
                        <strong>Magical fires:</strong> Click below to roll against the fire's DC.
                    </p>
                    <div style="text-align: center; margin-top: 8px;">
                        @Check[type:counteract|traits:water,evocation,magical]{Roll Counteract Check}
                    </div>
                </div>`;
            break;
        }
        case 20: {
            itemData.system.area = null;
            itemData.system.defense = null;
            itemData.system.damage = {};
            
            itemData.system.traits = itemData.system.traits || { value: [] };
            itemData.system.traits.value.push("magical");

            itemData.system.description = itemData.system.description || { value: "" };
            itemData.system.description.value += `<hr>
                <div style="padding: 10px; border: 2px solid #8a2be2; background: rgba(138, 43, 226, 0.1); border-radius: 4px;">
                    <p style="text-align: center; font-weight: bold; margin-bottom: 8px; color: #8a2be2;">SPELL SURGE</p>
                    <p style="margin-bottom: 0; font-size: 0.9em; text-align: center;">
                        Magic overflows! You immediately cast a spell from your repertoire.<br>
                        <strong>Max Level:</strong> ${itemData.system.level?.value || 1}<br>
                        <strong>Action Cost:</strong> 3 actions or fewer.
                    </p>
                </div>`;
            break;
        }







        
        default:
            console.log(`PF2e Wellspring Automator | No mechanical overrides defined for Surge #${surgeId} yet.`);
            break;
    }

    // 4. The Metamorph Protocol
    itemData.flags["pf2e-wellspring-automator"] = { isSurgeSpell: true };

    let surgeSpell = actor.items.find(i => i.flags["pf2e-wellspring-automator"]?.isSurgeSpell);

    if (surgeSpell) {
        console.log(`PF2e Wellspring Automator | Morphing existing surge shell into ${itemData.name}.`);
        const updateData = {
            _id: surgeSpell.id,
            name: itemData.name,
            img: itemData.img,
            system: itemData.system
        };
        await actor.updateEmbeddedDocuments("Item", [updateData]);
        surgeSpell = actor.items.get(surgeSpell.id);
    } else {
        console.log(`PF2e Wellspring Automator | Forging the primary surge shell.`);
        const createdItems = await actor.createEmbeddedDocuments("Item", [itemData]);
        surgeSpell = createdItems[0];
    }

    await surgeSpell.toMessage();

    // The Time-Release Assassin Protocol (60 Second Fuse)
    setTimeout(async () => {
        const currentActor = game.actors.get(actor.id);
        if (currentActor && currentActor.items.has(surgeSpell.id)) {
            await currentActor.deleteEmbeddedDocuments("Item", [surgeSpell.id]);
            console.log(`PF2e Wellspring Automator | 60-second fuse expired. Surge wiped from ${currentActor.name}'s sheet.`);
        }
    }, 60000); 
}