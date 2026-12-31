#priority 10
import crafttweaker.item.IItemStack;
import mods.jei.JEI;

// Cheaper lanterns, harder pistons
val lantern = <minecraft:lit_pumpkin>;
recipes.remove(lantern);
recipes.addShapeless("lantern_from_dust", lantern * 2, [<minecraft:pumpkin>, <ore:dustGlowstone>]);

recipes.remove(<minecraft:piston>);
recipes.addShaped("piston", <minecraft:piston>, [
    [<ore:plankWood>, <ore:plankWood>, <ore:plankWood>],
    [<ore:cobblestone>, <ore:blockIron>, <ore:cobblestone>],
    [<ore:cobblestone>, <ore:dustRedstone>, <ore:cobblestone>]
]);

val hidden as IItemStack[] = [<minecraft:dragon_egg>, <minecraft:barrier>];
for item in hidden {
    JEI.hide(item);
}

furnace.addRecipe(<minecraft:leather>, <minecraft:rotten_flesh>, 0.35);
print("Recipes are ready");
