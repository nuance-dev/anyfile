--!strict
-- What a player carries, with types.
local Players = game:GetService("Players")

export type Item = {
	name: string,
	weight: number,
	rarity: "common" | "rare" | "legendary",
}

local Inventory = {}
Inventory.__index = Inventory

type Self = { items: { Item }, limit: number }
export type Inventory = typeof(setmetatable({} :: Self, Inventory))

function Inventory.new(limit: number?): Inventory
	return setmetatable({ items = {}, limit = limit or 50 }, Inventory)
end

function Inventory.weight(self: Inventory): number
	local sum = 0
	for _, item in self.items do
		sum += item.weight
	end
	return sum
end

function Inventory.add(self: Inventory, item: Item): (boolean, string?)
	if self:weight() + item.weight > self.limit then
		return false, `{item.name} is too heavy`
	end
	table.insert(self.items, item)
	return true
end

Players.PlayerAdded:Connect(function(player: Player)
	local bag = Inventory.new()
	local ok, why = bag:add({ name = "Lantern", weight = 3, rarity = "common" })
	print(if ok then `{player.Name} has a lantern` else why)
end)

return Inventory
