import * as builders from "./builders.js";
import * as verbs from "./verbs.js";
import { SharedRenderer } from "./renderer.js";
import { CharacterController } from "./character-controller.js";
import { createInteraction } from "./interaction.js";

/**
 * Assemble the shared WorldKit passed to each world module init function.
 *
 * Parameters
 * ----------
 * container
 *     DOM element hosting the Three.js canvas.
 * callbacks
 *     Optional host callbacks including onSelectRepo, onHoverRepo, onHintUsed,
 *     and rendererOptions.
 *
 * Returns
 * -------
 * kit
 *     WorldKit object exposing renderer, createInteraction,
 *     createCharacterController, builders, verbs, selectRepo (name, meta with
 *     optional related list for the card), hoverRepo, regroupRepo,
 *     notifyHintUsed, and dispose.
 */
export function createWorldKit(container, callbacks = {}) {
  const renderer = new SharedRenderer(container, callbacks.rendererOptions ?? {});

  /**
   * Create a CharacterController wired to a character group and options.
   *
   * Parameters
   * ----------
   * characterGroup
   *     Three.js Group produced by builders.buildCharacter.
   * options
   *     Optional controller configuration overrides.
   *
   * Returns
   * -------
   * controller
   *     Configured CharacterController instance.
   */
  const createCharacterController = (characterGroup, options = {}) =>
    new CharacterController(characterGroup, options);

  /**
   * Notify the host UI that a repository item was selected inside a world.
   *
   * Parameters
   * ----------
   * repoName
   *     Selected repository name, or null when cleared.
   * meta
   *     Optional supplemental node metadata object.
   */
  const selectRepo = (repoName, meta = null) => {
    callbacks.onSelectRepo?.(repoName, meta);
  };

  /**
   * Notify the host UI that pointer hover changed over a repository item.
   *
   * Parameters
   * ----------
   * repoName
   *     Hovered repository name, or null when pointer leaves interactive meshes.
   * meta
   *     Optional supplemental hover context object.
   */
  const hoverRepo = (repoName, meta = null) => {
    callbacks.onHoverRepo?.(repoName, meta);
  };

  /**
   * Move a repo to another group (drag to regroup), saved locally per profile.
   *
   * Parameters
   * ----------
   * repoName
   *     Repository name.
   * clusterId
   *     Target cluster id.
   */
  const regroupRepo = (repoName, clusterId) => {
    callbacks.onRegroupRepo?.(repoName, clusterId);
  };

  /**
   * Notify the host UI that a control hint was triggered by user input.
   *
   * Parameters
   * ----------
   * hintKey
   *     Short key identifying the completed interaction hint.
   * detail
   *     Optional extra context payload.
   */
  const notifyHintUsed = (hintKey, detail = null) => {
    callbacks.onHintUsed?.(hintKey, detail);
  };

  /**
   * Dispose the shared renderer and release GPU resources.
   */
  const dispose = () => {
    renderer.dispose();
  };

  /**
   * Shared hover, click, keyboard and fly-to over the world's pickables().
   *
   * Parameters
   * ----------
   * options
   *     { getWorld, onHover, onSelect, onClose } (see interaction.js).
   *
   * Returns
   * -------
   * interaction
   *     Interaction handle with refresh, select, flyTo, close and dispose.
   */
  const interact = (options = {}) => createInteraction(renderer, options);

  return {
    renderer,
    createInteraction: interact,
    createCharacterController,
    builders,
    verbs,
    selectRepo,
    hoverRepo,
    regroupRepo,
    notifyHintUsed,
    dispose,
  };
}
