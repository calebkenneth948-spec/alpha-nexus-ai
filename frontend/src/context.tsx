import {createContext,useContext} from 'react'
import type {Market, NewsData, Session} from './types'
export const AppContext=createContext<{
  path:string;go:(path:string)=>void;market:Market|null;marketError:string;news:NewsData|null;
  session:Session|null;refreshSession:()=>void;refreshMarket:()=>void;signIn:()=>void;showSearch:()=>void;notify:(message:string)=>void;
  theme:string;setTheme:(theme:string)=>void;
}>({path:'/',go:()=>{},market:null,marketError:'',news:null,session:null,refreshSession:()=>{},refreshMarket:()=>{},
  signIn:()=>{},showSearch:()=>{},notify:()=>{},theme:'dark',setTheme:()=>{}})
export const useApp=()=>useContext(AppContext)
