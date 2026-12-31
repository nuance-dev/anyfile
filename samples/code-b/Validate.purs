module Validate where

import Prelude

import Data.Either (Either(..))
import Data.Foldable (traverse_)
import Data.String (length)
import Data.Validation.Semigroup (V, invalid, toEither)
import Effect (Effect)
import Effect.Console (log)

type Account = { name :: String, age :: Int }

data Problem = TooShort String Int | TooYoung Int

derive instance eqProblem :: Eq Problem

instance showProblem :: Show Problem where
  show (TooShort field n) = field <> " needs at least " <> show n <> " letters"
  show (TooYoung n) = "must be " <> show n <> " or older"

account :: String -> Int -> V (Array Problem) Account
account name age = { name: _, age: _ } <$> checkName <*> checkAge
  where
  checkName = if length name < 3 then invalid [ TooShort "name" 3 ] else pure name
  checkAge = if age < 18 then invalid [ TooYoung 18 ] else pure age

main :: Effect Unit
main = case toEither (account "Al" 12) of
  Left problems -> traverse_ (log <<< show) problems
  Right ok -> log ("Welcome, " <> ok.name)
