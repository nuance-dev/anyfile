-- A small inventory with a subclass
class Inventory
  new: => @items = {}

  add: (name, count = 1) =>
    @items[name] = (@items[name] or 0) + count

  total: =>
    n = 0
    n += count for _, count in pairs @items
    n

class BackPack extends Inventory
  size: 10

  add: (name, count = 1) =>
    error "backpack is full" if @total! + count > @size
    super name, count

pack = BackPack!
pack\add "rope"
pack\add "apple", 4
print "#{pack\total!} of #{pack.size} slots used"
print name, count for name, count in pairs pack.items
