(ns todo.app
  (:require [reagent.core :as r]
            [reagent.dom.client :as rdom]))

(defonce items (r/atom [{:text "Water the plants" :done? false}]))

(defn new-item []
  (let [draft (r/atom "")]
    (fn []
      [:form {:on-submit (fn [e]
                           (.preventDefault e)
                           (swap! items conj {:text @draft :done? false})
                           (reset! draft ""))}
       [:input {:value @draft
                :placeholder "What else?"
                :on-change #(reset! draft (.. % -target -value))}]])))

(defn app []
  [:main
   [:h1 (count (remove :done? @items)) " to do"]
   [new-item]
   (into [:ul]
         (map-indexed (fn [i {:keys [text done?]}]
                        ^{:key i}
                        [:li {:class (when done? "done")
                              :on-click #(swap! items update-in [i :done?] not)}
                         text])
                      @items))])

(defn ^:export init []
  (rdom/render (rdom/create-root (js/document.getElementById "app")) [app]))
