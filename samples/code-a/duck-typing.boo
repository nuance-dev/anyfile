import System

interface ITalker:
	def Talk() as string

class Duck(ITalker):
	[property(Name)]
	_name = "Donna"

	def Talk():
		return "Quack, I am ${Name}"

class Robot:
	def Talk():
		return "Beep"

def introduce(thing as duck):
	print thing.Talk()

for talker in Duck(), Robot():
	introduce(talker)

squares = [x * x for x in range(10) if x % 2 == 0]
print join(squares, ", ")
