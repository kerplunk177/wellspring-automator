import { registerWellspringHooks, promptWellspringCheck } from "./wellspring-tracker.js";
import { registerSurgeHooks, generateSurge } from "./surge-generator.js";

Hooks.once("init", () => {
    console.log("PF2e Wellspring Automator | Spooling up the chaotic magic...");
    
    
    game.modules.get("pf2e-wellspring-automator").api = {
        forcePrompt: (actor) => promptWellspringCheck(actor),
        forceSurge: (actor, level, rollResult) => generateSurge(actor, level, rollResult)
    };

    game.socket.on("system.pf2e", (data) => {
        if (data.action === "wellspringRemotePrompt" && data.actorId) {
            console.log(`Wellspring Automator | Payload breached the mainframe for Actor ID: ${data.actorId}`);
            
            const targetActor = game.actors.get(data.actorId);
            
            if (targetActor && targetActor.isOwner && !game.user.isGM) {
                game.modules.get("pf2e-wellspring-automator").api.forcePrompt(targetActor);
                console.log(`Wellspring Automator | SUCCESS! Forcing prompt for ${targetActor.name}.`);
            }
        }
    });
});

Hooks.once("ready", () => {
    if (!game.modules.get("dice-so-nice")?.active) {
        ui.notifications.error("Wellspring Automator: Dice So Nice! is not active. The spectacle requires it.");
        return;
    }

    registerWellspringHooks();
    registerSurgeHooks();
    
    console.log("PF2e Wellspring Automator | Ready to ruin some spell slots.");
});

Hooks.on("renderChatMessage", (message, html, data) => {
    const executeBtn = html.find(".surge-execute-btn");
    
    if (executeBtn.length > 0) {
        executeBtn.on("click", async (event) => {
            event.preventDefault();
            
            const btn = event.currentTarget;
            btn.disabled = true;
            btn.innerText = "Executed";

            const surgeId = parseInt(btn.dataset.surgeId);
            const spellLevel = parseInt(btn.dataset.level);
            const spellDC = parseInt(btn.dataset.dc);
            
            const actorId = message.speaker?.actor;
            const actor = game.actors.get(actorId);

            if (!actor) {
                ui.notifications.error("Wellspring Automator: Could not find the actor for this surge.");
                return;
            }

            const { executeSurgePayload } = await import('./rule-elements.js');
            executeSurgePayload(actor, surgeId, spellLevel, spellDC);
        });
    }
});